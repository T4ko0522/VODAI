package chat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	domainchat "github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/domain/preference"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

const (
	// FeedbackDecisionAccept marks a generated code proposal as accepted.
	FeedbackDecisionAccept = "accept"
	// FeedbackDecisionReject marks a generated code proposal as rejected.
	FeedbackDecisionReject = "reject"
	// FeedbackDecisionImplicitReject marks an accepted proposal as undone shortly after apply.
	FeedbackDecisionImplicitReject = "implicit_reject"
)

var (
	// ErrInvalidFeedbackDecision means the request decision is outside the public enum.
	ErrInvalidFeedbackDecision = errors.New("invalid feedback decision")
	// ErrFeedbackNotCodeRequest means the target message is not a completed code_request assistant response.
	ErrFeedbackNotCodeRequest = errors.New("feedback target is not a code_request message")
)

type feedbackMessageRepository interface {
	GetByID(ctx context.Context, id, userID string) (domainchat.Message, error)
	MergeMetadata(ctx context.Context, id, userID string, patch json.RawMessage) (domainchat.Message, error)
	PrecedingUserMessage(ctx context.Context, conversationID, userID string, before time.Time) (domainchat.Message, error)
}

type feedbackConversationRepository interface {
	Get(ctx context.Context, id, userID string) (domainchat.Conversation, error)
}

type feedbackChatStorage interface {
	Get(ctx context.Context, key string) (miniostore.ChatPayload, error)
}

type feedbackCompleter interface {
	Complete(ctx context.Context, role llm.Role, messages []llm.Message) (string, error)
}

type feedbackPreferenceRepository interface {
	AdjustWeightByKey(ctx context.Context, in postgres.PreferenceAdjustInput) (bool, error)
}

type feedbackArtifactRepository interface {
	InsertGenerated(ctx context.Context, in postgres.CodeArtifactInput) (string, error)
}

// FeedbackService applies accept/reject feedback to chat messages and preference weights.
type FeedbackService struct {
	messages      feedbackMessageRepository
	conversations feedbackConversationRepository
	storage       feedbackChatStorage
	completer     feedbackCompleter
	preferences   feedbackPreferenceRepository
	artifacts     feedbackArtifactRepository
	log           *slog.Logger
	now           func() time.Time
}

// NewFeedbackService wires feedback dependencies.
func NewFeedbackService(
	messages feedbackMessageRepository,
	conversations feedbackConversationRepository,
	storage feedbackChatStorage,
	completer feedbackCompleter,
	preferences feedbackPreferenceRepository,
	artifacts feedbackArtifactRepository,
	log *slog.Logger,
) *FeedbackService {
	return &FeedbackService{
		messages:      messages,
		conversations: conversations,
		storage:       storage,
		completer:     completer,
		preferences:   preferences,
		artifacts:     artifacts,
		log:           log,
		now:           func() time.Time { return time.Now().UTC() },
	}
}

// FeedbackInput is one message-level accept/reject operation.
type FeedbackInput struct {
	MessageID            string
	UserID               string
	Decision             string
	AppliedPaths         []string
	WorkspaceManifestKey string
}

// FeedbackResult is returned to the HTTP layer.
type FeedbackResult struct {
	Decision       string
	CodeArtifactID string
	UpdatedKeys    []string
}

type feedbackMetadata struct {
	ResponseType   string            `json:"response_type"`
	Requirements   *llm.Requirements `json:"requirements"`
	Feedback       *previousFeedback `json:"feedback"`
	CodeArtifactID string            `json:"code_artifact_id"`
	Decision       string            `json:"decision"`
}

type previousFeedback struct {
	Decision    string   `json:"decision"`
	AppliedKeys []string `json:"applied_keys"`
	AppliedAt   string   `json:"applied_at"`
}

// ApplyFeedback records feedback metadata and updates preference weights best-effort.
func (s *FeedbackService) ApplyFeedback(ctx context.Context, in FeedbackInput) (FeedbackResult, error) {
	in.Decision = strings.TrimSpace(in.Decision)
	if !IsValidFeedbackDecision(in.Decision) {
		return FeedbackResult{}, ErrInvalidFeedbackDecision
	}

	msg, err := s.messages.GetByID(ctx, in.MessageID, in.UserID)
	if err != nil {
		return FeedbackResult{}, fmt.Errorf("get feedback message: %w", err)
	}
	if msg.Role != domainchat.RoleAssistant || msg.Status != domainchat.StatusCompleted {
		return FeedbackResult{}, ErrFeedbackNotCodeRequest
	}

	meta, err := parseFeedbackMetadata(msg.Metadata)
	if err != nil {
		return FeedbackResult{}, fmt.Errorf("parse feedback message metadata: %w", err)
	}
	if meta.ResponseType != string(llm.ResponseTypeCodeRequest) {
		return FeedbackResult{}, ErrFeedbackNotCodeRequest
	}
	if meta.Feedback != nil && meta.Feedback.Decision == in.Decision {
		return FeedbackResult{
			Decision:       in.Decision,
			CodeArtifactID: meta.CodeArtifactID,
			UpdatedKeys:    uniqueStrings(meta.Feedback.AppliedKeys),
		}, nil
	}

	conv, err := s.conversations.Get(ctx, msg.ConversationID, in.UserID)
	if err != nil {
		return FeedbackResult{}, fmt.Errorf("get feedback conversation: %w", err)
	}

	assistantPayload, assistantErr := s.loadPayload(ctx, msg)
	keys := make([]string, 0)
	if assistantErr != nil {
		s.log.Warn("feedback assistant payload unavailable; skipping preference update",
			"message_id", msg.ID, "error", assistantErr)
	} else {
		keys = s.extractPreferenceKeys(ctx, msg, assistantPayload, meta)
	}

	var codeArtifactID string
	if in.Decision == FeedbackDecisionAccept && s.artifacts != nil {
		codeArtifactID = s.insertCodeArtifact(ctx, in, conv.ProjectID, proposalTitle(meta, assistantPayload))
	}

	requirements := requirementsFromPayload(assistantPayload, meta.Requirements)
	if len(keys) > 0 {
		evidenceArtifactID := codeArtifactID
		if evidenceArtifactID == "" {
			evidenceArtifactID = meta.CodeArtifactID
		}
		s.applyWeightChanges(ctx, in.UserID, msg.ConversationID, evidenceArtifactID, meta.Feedback, in.Decision, keys, requirements)
	}

	appliedAt := s.now().UTC()
	patch, err := buildFeedbackMetadataPatch(in, codeArtifactID, keys, appliedAt)
	if err != nil {
		return FeedbackResult{}, err
	}
	if _, err := s.messages.MergeMetadata(ctx, msg.ID, in.UserID, patch); err != nil {
		return FeedbackResult{}, fmt.Errorf("merge feedback metadata: %w", err)
	}

	return FeedbackResult{
		Decision:       in.Decision,
		CodeArtifactID: codeArtifactID,
		UpdatedKeys:    keys,
	}, nil
}

// IsValidFeedbackDecision checks the public feedback decision enum.
func IsValidFeedbackDecision(decision string) bool {
	switch decision {
	case FeedbackDecisionAccept, FeedbackDecisionReject, FeedbackDecisionImplicitReject:
		return true
	default:
		return false
	}
}

func parseFeedbackMetadata(raw json.RawMessage) (feedbackMetadata, error) {
	if len(raw) == 0 {
		raw = json.RawMessage(`{}`)
	}
	var meta feedbackMetadata
	if err := json.Unmarshal(raw, &meta); err != nil {
		return feedbackMetadata{}, fmt.Errorf("unmarshal feedback metadata: %w", err)
	}
	return meta, nil
}

func (s *FeedbackService) loadPayload(ctx context.Context, msg domainchat.Message) (miniostore.ChatPayload, error) {
	if msg.ContentStorageKey == nil {
		if msg.LegacyContent == nil {
			return miniostore.ChatPayload{}, fmt.Errorf("message has no storage key")
		}
		return miniostore.ChatPayload{Content: *msg.LegacyContent}, nil
	}
	payload, err := s.storage.Get(ctx, *msg.ContentStorageKey)
	if err != nil {
		return miniostore.ChatPayload{}, fmt.Errorf("get chat payload: %w", err)
	}
	return payload, nil
}

func (s *FeedbackService) extractPreferenceKeys(
	ctx context.Context,
	msg domainchat.Message,
	assistantPayload miniostore.ChatPayload,
	meta feedbackMetadata,
) []string {
	prev, err := s.messages.PrecedingUserMessage(ctx, msg.ConversationID, msg.UserID, msg.CreatedAt)
	if err != nil {
		s.log.Warn("feedback preceding user message unavailable; skipping preference update",
			"message_id", msg.ID, "error", err)
		return nil
	}
	userPayload, err := s.loadPayload(ctx, prev)
	if err != nil {
		s.log.Warn("feedback user payload unavailable; skipping preference update",
			"message_id", msg.ID, "user_message_id", prev.ID, "error", err)
		return nil
	}

	requirements := requirementsFromPayload(assistantPayload, meta.Requirements)
	transcript := []preference.TranscriptMessage{
		{Role: string(domainchat.RoleUser), Content: userPayload.Content},
		{Role: string(domainchat.RoleAssistant), Content: assistantTranscriptContent(assistantPayload.Content, requirements)},
	}
	raw, err := s.completer.Complete(ctx, llm.RoleChat, preference.BuildExtractionMessages(transcript))
	if err != nil {
		s.log.Warn("feedback preference extraction failed; skipping preference update",
			"message_id", msg.ID, "error", err)
		return nil
	}
	extracted, err := preference.ParseExtraction(raw)
	if err != nil {
		s.log.Warn("feedback preference extraction parse failed; skipping preference update",
			"message_id", msg.ID, "error", err)
		return nil
	}
	keys := make([]string, 0, len(extracted))
	for _, item := range extracted {
		keys = append(keys, item.Key)
	}
	return uniqueStrings(keys)
}

func requirementsFromPayload(payload miniostore.ChatPayload, fallback *llm.Requirements) *llm.Requirements {
	if len(payload.Requirements) == 0 {
		return fallback
	}
	var req llm.Requirements
	if err := json.Unmarshal(payload.Requirements, &req); err != nil {
		return fallback
	}
	return &req
}

func assistantTranscriptContent(content string, requirements *llm.Requirements) string {
	var b strings.Builder
	b.WriteString(strings.TrimSpace(content))
	if requirements == nil {
		return strings.TrimSpace(b.String())
	}
	if requirements.Summary != "" {
		fmt.Fprintf(&b, "\nRequirements summary: %s", requirements.Summary)
	}
	for _, action := range requirements.Actions {
		if strings.TrimSpace(action.Description) == "" {
			continue
		}
		fmt.Fprintf(&b, "\nAction [%s]: %s", action.Type, action.Description)
	}
	return strings.TrimSpace(b.String())
}

func (s *FeedbackService) insertCodeArtifact(ctx context.Context, in FeedbackInput, projectID, title string) string {
	var objectKey *string
	if strings.TrimSpace(in.WorkspaceManifestKey) != "" {
		v := strings.TrimSpace(in.WorkspaceManifestKey)
		objectKey = &v
	}
	id, err := s.artifacts.InsertGenerated(ctx, postgres.CodeArtifactInput{
		UserID:          in.UserID,
		ProjectID:       projectID,
		Title:           title,
		ObjectKeyBundle: objectKey,
	})
	if err != nil {
		s.log.Warn("insert feedback code artifact failed; continuing without artifact",
			"message_id", in.MessageID, "error", err)
		return ""
	}
	return id
}

func proposalTitle(meta feedbackMetadata, payload miniostore.ChatPayload) string {
	requirements := requirementsFromPayload(payload, meta.Requirements)
	if requirements != nil && strings.TrimSpace(requirements.Summary) != "" {
		return strings.TrimSpace(requirements.Summary)
	}
	if strings.TrimSpace(payload.Content) != "" {
		return strings.TrimSpace(payload.Content)
	}
	return "Chat code proposal"
}

func (s *FeedbackService) applyWeightChanges(
	ctx context.Context,
	userID, conversationID, codeArtifactID string,
	previous *previousFeedback,
	decision string,
	keys []string,
	requirements *llm.Requirements,
) {
	if previous != nil {
		previousDelta := feedbackDelta(previous.Decision)
		if previousDelta != 0 {
			for _, key := range uniqueStrings(previous.AppliedKeys) {
				s.adjustPreference(ctx, postgres.PreferenceAdjustInput{
					UserID:   userID,
					Key:      key,
					Delta:    -previousDelta,
					Evidence: feedbackEvidence(conversationID, codeArtifactID, s.now()),
				})
			}
		}
	}

	delta := feedbackDelta(decision)
	for _, key := range keys {
		s.adjustPreference(ctx, postgres.PreferenceAdjustInput{
			UserID:          userID,
			Key:             key,
			Delta:           delta,
			CreateIfMissing: decision == FeedbackDecisionAccept,
			Title:           preferenceTitle(key, requirements),
			Content:         preferenceContent(key, requirements),
			Tags:            []string{"accept_reject"},
			Evidence:        feedbackEvidence(conversationID, codeArtifactID, s.now()),
		})
	}
}

func (s *FeedbackService) adjustPreference(ctx context.Context, in postgres.PreferenceAdjustInput) {
	if _, err := s.preferences.AdjustWeightByKey(ctx, in); err != nil {
		s.log.Warn("adjust feedback preference failed; continuing",
			"user_id", in.UserID, "key", in.Key, "delta", in.Delta, "error", err)
	}
}

func feedbackDelta(decision string) float64 {
	switch decision {
	case FeedbackDecisionAccept:
		return 1.0
	case FeedbackDecisionReject:
		return -0.5
	case FeedbackDecisionImplicitReject:
		return -0.3
	default:
		return 0
	}
}

func feedbackEvidence(conversationID, codeArtifactID string, now time.Time) json.RawMessage {
	out := map[string]any{
		"conversation_ids": []string{conversationID},
		"last_feedback_at": now.UTC().Format(time.RFC3339),
	}
	if codeArtifactID != "" {
		out["code_artifact_id"] = codeArtifactID
	}
	data, err := json.Marshal(out)
	if err != nil {
		return nil
	}
	return data
}

func preferenceTitle(key string, requirements *llm.Requirements) string {
	if requirements != nil && strings.TrimSpace(requirements.Summary) != "" {
		return strings.TrimSpace(requirements.Summary)
	}
	return "採否フィードバック: " + key
}

func preferenceContent(key string, requirements *llm.Requirements) string {
	if requirements == nil || len(requirements.Actions) == 0 {
		return "採否フィードバックから抽出された嗜好 key: " + key
	}
	parts := make([]string, 0, len(requirements.Actions))
	for _, action := range requirements.Actions {
		if strings.TrimSpace(action.Description) == "" {
			continue
		}
		parts = append(parts, strings.TrimSpace(action.Description))
	}
	if len(parts) == 0 {
		return "採否フィードバックから抽出された嗜好 key: " + key
	}
	return strings.Join(parts, " / ")
}

func buildFeedbackMetadataPatch(in FeedbackInput, codeArtifactID string, keys []string, appliedAt time.Time) (json.RawMessage, error) {
	accepted := in.Decision == FeedbackDecisionAccept
	feedback := map[string]any{
		"decision":      in.Decision,
		"applied_keys":  keys,
		"applied_at":    appliedAt.UTC().Format(time.RFC3339),
		"applied_paths": normalizedPaths(in.AppliedPaths),
	}
	if strings.TrimSpace(in.WorkspaceManifestKey) != "" {
		feedback["workspace_manifest_key"] = strings.TrimSpace(in.WorkspaceManifestKey)
	}
	patch := map[string]any{
		"accepted":         accepted,
		"accepted_at":      appliedAt.UTC().Format(time.RFC3339),
		"decision":         in.Decision,
		"code_artifact_id": nil,
		"feedback":         feedback,
	}
	if codeArtifactID != "" {
		patch["code_artifact_id"] = codeArtifactID
	}
	data, err := json.Marshal(patch)
	if err != nil {
		return nil, fmt.Errorf("marshal feedback metadata patch: %w", err)
	}
	return data, nil
}

func normalizedPaths(paths []string) []string {
	out := make([]string, 0, len(paths))
	for _, path := range paths {
		path = strings.TrimSpace(path)
		if path == "" || slices.Contains(out, path) {
			continue
		}
		out = append(out, path)
	}
	return out
}

func uniqueStrings(values []string) []string {
	out := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" || slices.Contains(out, value) {
			continue
		}
		out = append(out, value)
	}
	return out
}
