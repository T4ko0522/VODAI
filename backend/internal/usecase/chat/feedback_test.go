package chat

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"reflect"
	"testing"
	"time"

	domainchat "github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

type fakeFeedbackMessages struct {
	target    domainchat.Message
	previous  domainchat.Message
	merged    json.RawMessage
	mergeCall int
}

func (f *fakeFeedbackMessages) GetByID(_ context.Context, _, _ string) (domainchat.Message, error) {
	return f.target, nil
}

func (f *fakeFeedbackMessages) MergeMetadata(_ context.Context, _, _ string, patch json.RawMessage) (domainchat.Message, error) {
	f.mergeCall++
	f.merged = append(json.RawMessage(nil), patch...)
	f.target.Metadata = patch
	return f.target, nil
}

func (f *fakeFeedbackMessages) PrecedingUserMessage(
	_ context.Context,
	_, _ string,
	_ time.Time,
) (domainchat.Message, error) {
	return f.previous, nil
}

type fakeFeedbackConversations struct {
	conversation domainchat.Conversation
}

func (f fakeFeedbackConversations) Get(_ context.Context, _, _ string) (domainchat.Conversation, error) {
	return f.conversation, nil
}

type fakeFeedbackStorage struct {
	payloads map[string]miniostore.ChatPayload
}

func (f fakeFeedbackStorage) Get(_ context.Context, key string) (miniostore.ChatPayload, error) {
	payload, ok := f.payloads[key]
	if !ok {
		return miniostore.ChatPayload{}, errors.New("missing payload")
	}
	return payload, nil
}

type fakeFeedbackCompleter struct {
	raw   string
	calls int
}

func (f *fakeFeedbackCompleter) Complete(_ context.Context, _ llm.Role, _ []llm.Message) (string, error) {
	f.calls++
	return f.raw, nil
}

type fakeFeedbackPreferences struct {
	inputs []postgres.PreferenceAdjustInput
}

func (f *fakeFeedbackPreferences) AdjustWeightByKey(_ context.Context, in postgres.PreferenceAdjustInput) (bool, error) {
	f.inputs = append(f.inputs, in)
	return in.CreateIfMissing, nil
}

type fakeFeedbackArtifacts struct {
	id     string
	inputs []postgres.CodeArtifactInput
}

func (f *fakeFeedbackArtifacts) InsertGenerated(_ context.Context, in postgres.CodeArtifactInput) (string, error) {
	f.inputs = append(f.inputs, in)
	return f.id, nil
}

func TestFeedbackServiceApplyFeedbackAdjustsByDecision(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name            string
		decision        string
		wantDelta       float64
		wantCreate      bool
		wantArtifactCnt int
	}{
		{name: "accept creates preference and artifact", decision: FeedbackDecisionAccept, wantDelta: 1.0, wantCreate: true, wantArtifactCnt: 1},
		{name: "reject only adjusts existing preference", decision: FeedbackDecisionReject, wantDelta: -0.5, wantCreate: false},
		{name: "implicit reject uses smaller negative delta", decision: FeedbackDecisionImplicitReject, wantDelta: -0.3, wantCreate: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			svc, deps := newFeedbackServiceForTest(t, extractionJSON("subtitle.font_size"))

			result, err := svc.ApplyFeedback(t.Context(), FeedbackInput{
				MessageID:            "assistant-1",
				UserID:               "user-1",
				Decision:             tt.decision,
				AppliedPaths:         []string{"src/clips/a.tsx"},
				WorkspaceManifestKey: "workspace/manifest.json",
			})
			if err != nil {
				t.Fatalf("ApplyFeedback returned error: %v", err)
			}
			if result.Decision != tt.decision {
				t.Fatalf("decision: got %s, want %s", result.Decision, tt.decision)
			}
			if !reflect.DeepEqual(result.UpdatedKeys, []string{"subtitle.font_size"}) {
				t.Fatalf("updated keys: got %v", result.UpdatedKeys)
			}
			if len(deps.preferences.inputs) != 1 {
				t.Fatalf("adjust calls: got %d, want 1", len(deps.preferences.inputs))
			}
			got := deps.preferences.inputs[0]
			if got.Delta != tt.wantDelta {
				t.Errorf("delta: got %v, want %v", got.Delta, tt.wantDelta)
			}
			if got.CreateIfMissing != tt.wantCreate {
				t.Errorf("createIfMissing: got %v, want %v", got.CreateIfMissing, tt.wantCreate)
			}
			if len(deps.artifacts.inputs) != tt.wantArtifactCnt {
				t.Errorf("artifact calls: got %d, want %d", len(deps.artifacts.inputs), tt.wantArtifactCnt)
			}
			var patch map[string]any
			if err := json.Unmarshal(deps.messages.merged, &patch); err != nil {
				t.Fatalf("unmarshal metadata patch: %v", err)
			}
			if patch["decision"] != tt.decision {
				t.Errorf("metadata decision: got %v, want %s", patch["decision"], tt.decision)
			}
		})
	}
}

func TestFeedbackServiceApplyFeedbackSameDecisionNoop(t *testing.T) {
	t.Parallel()
	svc, deps := newFeedbackServiceForTest(t, extractionJSON("subtitle.font_size"))
	deps.messages.target.Metadata = metadataJSON(t, string(llm.ResponseTypeCodeRequest), &previousFeedback{
		Decision:    FeedbackDecisionAccept,
		AppliedKeys: []string{"subtitle.font_size"},
		AppliedAt:   "2026-06-13T00:00:00Z",
	}, "artifact-old")

	result, err := svc.ApplyFeedback(t.Context(), FeedbackInput{
		MessageID: "assistant-1",
		UserID:    "user-1",
		Decision:  FeedbackDecisionAccept,
	})
	if err != nil {
		t.Fatalf("ApplyFeedback returned error: %v", err)
	}
	if !reflect.DeepEqual(result.UpdatedKeys, []string{"subtitle.font_size"}) {
		t.Fatalf("updated keys: got %v", result.UpdatedKeys)
	}
	if result.CodeArtifactID != "artifact-old" {
		t.Fatalf("artifact id: got %q, want artifact-old", result.CodeArtifactID)
	}
	if deps.completer.calls != 0 {
		t.Errorf("completer calls: got %d, want 0", deps.completer.calls)
	}
	if len(deps.preferences.inputs) != 0 {
		t.Errorf("adjust calls: got %d, want 0", len(deps.preferences.inputs))
	}
	if deps.messages.mergeCall != 0 {
		t.Errorf("merge calls: got %d, want 0", deps.messages.mergeCall)
	}
}

func TestFeedbackServiceApplyFeedbackReversesPreviousDecision(t *testing.T) {
	t.Parallel()
	svc, deps := newFeedbackServiceForTest(t, extractionJSON("subtitle.color"))
	deps.messages.target.Metadata = metadataJSON(t, string(llm.ResponseTypeCodeRequest), &previousFeedback{
		Decision:    FeedbackDecisionAccept,
		AppliedKeys: []string{"subtitle.font_size"},
		AppliedAt:   "2026-06-13T00:00:00Z",
	}, "artifact-old")

	if _, err := svc.ApplyFeedback(t.Context(), FeedbackInput{
		MessageID: "assistant-1",
		UserID:    "user-1",
		Decision:  FeedbackDecisionReject,
	}); err != nil {
		t.Fatalf("ApplyFeedback returned error: %v", err)
	}
	if len(deps.preferences.inputs) != 2 {
		t.Fatalf("adjust calls: got %d, want 2", len(deps.preferences.inputs))
	}
	if deps.preferences.inputs[0].Key != "subtitle.font_size" || deps.preferences.inputs[0].Delta != -1.0 {
		t.Fatalf("reverse adjust: got key=%s delta=%v", deps.preferences.inputs[0].Key, deps.preferences.inputs[0].Delta)
	}
	if deps.preferences.inputs[1].Key != "subtitle.color" || deps.preferences.inputs[1].Delta != -0.5 {
		t.Fatalf("new adjust: got key=%s delta=%v", deps.preferences.inputs[1].Key, deps.preferences.inputs[1].Delta)
	}
}

func TestFeedbackServiceApplyFeedbackExtractionEmptyRecordsMetadataOnly(t *testing.T) {
	t.Parallel()
	svc, deps := newFeedbackServiceForTest(t, `{"preferences":[]}`)

	result, err := svc.ApplyFeedback(t.Context(), FeedbackInput{
		MessageID: "assistant-1",
		UserID:    "user-1",
		Decision:  FeedbackDecisionReject,
	})
	if err != nil {
		t.Fatalf("ApplyFeedback returned error: %v", err)
	}
	if len(result.UpdatedKeys) != 0 {
		t.Fatalf("updated keys: got %v, want empty", result.UpdatedKeys)
	}
	if len(deps.preferences.inputs) != 0 {
		t.Fatalf("adjust calls: got %d, want 0", len(deps.preferences.inputs))
	}
	if deps.messages.mergeCall != 1 {
		t.Fatalf("merge calls: got %d, want 1", deps.messages.mergeCall)
	}
}

func TestFeedbackServiceApplyFeedbackRejectsNonCodeRequest(t *testing.T) {
	t.Parallel()
	svc, deps := newFeedbackServiceForTest(t, extractionJSON("subtitle.font_size"))
	deps.messages.target.Metadata = metadataJSON(t, string(llm.ResponseTypeChatReply), nil, "")

	_, err := svc.ApplyFeedback(t.Context(), FeedbackInput{
		MessageID: "assistant-1",
		UserID:    "user-1",
		Decision:  FeedbackDecisionAccept,
	})
	if !errors.Is(err, ErrFeedbackNotCodeRequest) {
		t.Fatalf("error: got %v, want ErrFeedbackNotCodeRequest", err)
	}
	if len(deps.preferences.inputs) != 0 {
		t.Fatalf("adjust calls: got %d, want 0", len(deps.preferences.inputs))
	}
}

type feedbackTestDeps struct {
	messages    *fakeFeedbackMessages
	completer   *fakeFeedbackCompleter
	preferences *fakeFeedbackPreferences
	artifacts   *fakeFeedbackArtifacts
}

func newFeedbackServiceForTest(t *testing.T, llmRaw string) (*FeedbackService, feedbackTestDeps) {
	t.Helper()

	assistantKey := "assistant-key"
	userKey := "user-key"
	requirements := llm.Requirements{
		Summary: "テロップを大きくする",
		Actions: []llm.Action{
			{Type: "change_style", Description: "字幕フォントサイズを大きくする"},
		},
	}
	reqRaw, err := json.Marshal(requirements)
	if err != nil {
		t.Fatalf("marshal requirements: %v", err)
	}
	createdAt := time.Date(2026, 6, 13, 12, 0, 0, 0, time.UTC)

	messages := &fakeFeedbackMessages{
		target: domainchat.Message{
			ID:                "assistant-1",
			UserID:            "user-1",
			ConversationID:    "conversation-1",
			Role:              domainchat.RoleAssistant,
			Status:            domainchat.StatusCompleted,
			ContentStorageKey: &assistantKey,
			Metadata:          metadataJSON(t, string(llm.ResponseTypeCodeRequest), nil, ""),
			CreatedAt:         createdAt,
		},
		previous: domainchat.Message{
			ID:                "user-message-1",
			UserID:            "user-1",
			ConversationID:    "conversation-1",
			Role:              domainchat.RoleUser,
			Status:            domainchat.StatusCompleted,
			ContentStorageKey: &userKey,
			CreatedAt:         createdAt.Add(-time.Minute),
		},
	}
	completer := &fakeFeedbackCompleter{raw: llmRaw}
	preferences := &fakeFeedbackPreferences{}
	artifacts := &fakeFeedbackArtifacts{id: "artifact-1"}
	svc := NewFeedbackService(
		messages,
		fakeFeedbackConversations{conversation: domainchat.Conversation{
			ID:        "conversation-1",
			UserID:    "user-1",
			ProjectID: "project-1",
		}},
		fakeFeedbackStorage{payloads: map[string]miniostore.ChatPayload{
			assistantKey: {
				Content:      "変更案を作成しました",
				ResponseType: string(llm.ResponseTypeCodeRequest),
				Requirements: reqRaw,
			},
			userKey: {Content: "字幕をもっと大きくして"},
		}},
		completer,
		preferences,
		artifacts,
		slog.New(slog.NewTextHandler(io.Discard, nil)),
	)
	fixedNow := time.Date(2026, 6, 13, 13, 0, 0, 0, time.UTC)
	svc.now = func() time.Time { return fixedNow }
	return svc, feedbackTestDeps{
		messages:    messages,
		completer:   completer,
		preferences: preferences,
		artifacts:   artifacts,
	}
}

func metadataJSON(t *testing.T, responseType string, feedback *previousFeedback, codeArtifactID string) json.RawMessage {
	t.Helper()
	meta := map[string]any{
		"response_type": responseType,
		"requirements": llm.Requirements{
			Summary: "テロップを大きくする",
			Actions: []llm.Action{
				{Type: "change_style", Description: "字幕フォントサイズを大きくする"},
			},
		},
	}
	if feedback != nil {
		meta["feedback"] = feedback
		meta["decision"] = feedback.Decision
	}
	if codeArtifactID != "" {
		meta["code_artifact_id"] = codeArtifactID
	}
	data, err := json.Marshal(meta)
	if err != nil {
		t.Fatalf("marshal metadata: %v", err)
	}
	return data
}

func extractionJSON(key string) string {
	return `{"preferences":[{"key":"` + key + `","title":"字幕設定","content":"字幕の見た目を調整する","value":{"value":"x"},"tags":["字幕"],"confidence":0.8}]}`
}
