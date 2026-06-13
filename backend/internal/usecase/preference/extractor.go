// Package preference は会話履歴から編集嗜好を抽出するバッチ処理 (設計書 §4.1) を提供する。
package preference

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	domainpreference "github.com/T4ko0522/VODAI/backend/internal/domain/preference"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

const (
	extractInterval     = 1 * time.Hour
	extractMinInterval  = 1 * time.Hour
	extractUserBatch    = 20
	extractMessageLimit = 50
)

type messageLister interface {
	ListCompletedSince(ctx context.Context, userID string, since time.Time, limit int) ([]chat.Message, error)
}

type bodyLoader interface {
	Get(ctx context.Context, key string) (miniostore.ChatPayload, error)
}

type preferenceWriter interface {
	UpsertByKey(ctx context.Context, in postgres.PreferenceUpsertInput) (bool, error)
	SweepLowWeight(ctx context.Context, userID string) (int, error)
}

type cursorStore interface {
	DueUsers(ctx context.Context, minInterval time.Duration, limit int) ([]postgres.DueUser, error)
	Advance(ctx context.Context, userID string, watermark time.Time) error
}

type completer interface {
	Complete(ctx context.Context, role llm.Role, messages []llm.Message) (string, error)
}

// Extractor periodically extracts durable editing preferences from chat history.
type Extractor struct {
	messages    messageLister
	storage     bodyLoader
	preferences preferenceWriter
	cursors     cursorStore
	llm         completer
	log         *slog.Logger
}

// NewExtractor constructs a chat preference extractor.
func NewExtractor(
	messages messageLister,
	storage bodyLoader,
	preferences preferenceWriter,
	cursors cursorStore,
	llmClient completer,
	log *slog.Logger,
) *Extractor {
	return &Extractor{
		messages:    messages,
		storage:     storage,
		preferences: preferences,
		cursors:     cursors,
		llm:         llmClient,
		log:         log,
	}
}

// Run drives the extractor tick loop until ctx is cancelled.
func (e *Extractor) Run(ctx context.Context) {
	ticker := time.NewTicker(extractInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			e.extractAll(ctx)
		}
	}
}

func (e *Extractor) extractAll(ctx context.Context) {
	users, err := e.cursors.DueUsers(ctx, extractMinInterval, extractUserBatch)
	if err != nil {
		e.log.Error("list preference extraction users failed", "error", err)
		return
	}
	if len(users) == 0 {
		return
	}

	extracted := 0
	failed := 0
	for _, user := range users {
		if ctx.Err() != nil {
			return
		}
		if err := e.extractUser(ctx, user); err != nil {
			failed++
			e.log.Warn("preference extraction user failed",
				"error", err,
				"user_id", user.UserID,
				"since", user.Since,
				"watermark", user.Watermark,
			)
			continue
		}
		extracted++
	}

	e.log.Info("preference extraction tick",
		"scanned", len(users),
		"extracted", extracted,
		"failed", failed,
	)
}

func (e *Extractor) extractUser(ctx context.Context, user postgres.DueUser) error {
	messages, err := e.messages.ListCompletedSince(ctx, user.UserID, user.Since, extractMessageLimit)
	if err != nil {
		return fmt.Errorf("list completed chat messages for preference extraction: %w", err)
	}
	if len(messages) == 0 {
		if err := e.cursors.Advance(ctx, user.UserID, user.Watermark); err != nil {
			return fmt.Errorf("advance empty preference extraction cursor: %w", err)
		}
		return nil
	}

	transcript := make([]domainpreference.TranscriptMessage, 0, len(messages))
	conversationIDs := make([]string, 0, len(messages))
	seenConversations := make(map[string]struct{}, len(messages))
	for _, message := range messages {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if message.CreatedAt.After(user.Watermark) {
			// DueUsers の watermark はこの tick で処理する上限。後続メッセージは次回に回す。
			continue
		}
		if _, ok := seenConversations[message.ConversationID]; !ok {
			seenConversations[message.ConversationID] = struct{}{}
			conversationIDs = append(conversationIDs, message.ConversationID)
		}
		if message.ContentStorageKey == nil || *message.ContentStorageKey == "" {
			e.log.Warn("preference extraction message body missing storage key",
				"user_id", user.UserID,
				"message_id", message.ID,
				"conversation_id", message.ConversationID,
			)
			continue
		}
		payload, err := e.storage.Get(ctx, *message.ContentStorageKey)
		if err != nil {
			e.log.Warn("preference extraction message body load failed",
				"error", err,
				"user_id", user.UserID,
				"message_id", message.ID,
				"conversation_id", message.ConversationID,
			)
			continue
		}
		transcript = append(transcript, domainpreference.TranscriptMessage{
			Role:    string(message.Role),
			Content: payload.Content,
		})
	}

	if len(transcript) == 0 {
		if err := e.cursors.Advance(ctx, user.UserID, user.Watermark); err != nil {
			return fmt.Errorf("advance skipped preference extraction cursor: %w", err)
		}
		return nil
	}

	extractionMessages := domainpreference.BuildExtractionMessages(transcript)
	raw, err := e.llm.Complete(ctx, llm.RoleChat, extractionMessages)
	if err != nil {
		return fmt.Errorf("complete preference extraction: %w", err)
	}
	extracted, err := domainpreference.ParseExtraction(raw)
	if err != nil {
		return fmt.Errorf("parse preference extraction: %w", err)
	}

	evidence, err := buildExtractionEvidence(conversationIDs, time.Now().UTC())
	if err != nil {
		return err
	}
	for _, item := range extracted {
		if _, err := e.preferences.UpsertByKey(ctx, postgres.PreferenceUpsertInput{
			UserID:     user.UserID,
			Key:        item.Key,
			Title:      item.Title,
			Content:    item.Content,
			Value:      item.Value,
			Tags:       item.Tags,
			Confidence: item.Confidence,
			Evidence:   evidence,
		}); err != nil {
			return fmt.Errorf("upsert extracted preference: %w", err)
		}
	}
	if _, err := e.preferences.SweepLowWeight(ctx, user.UserID); err != nil {
		return fmt.Errorf("sweep low-weight preferences: %w", err)
	}
	if err := e.cursors.Advance(ctx, user.UserID, user.Watermark); err != nil {
		return fmt.Errorf("advance preference extraction cursor: %w", err)
	}
	return nil
}

func buildExtractionEvidence(conversationIDs []string, now time.Time) (json.RawMessage, error) {
	out := struct {
		ConversationIDs []string `json:"conversation_ids"`
		LastExtractedAt string   `json:"last_extracted_at"`
	}{
		ConversationIDs: conversationIDs,
		LastExtractedAt: now.Format(time.RFC3339),
	}
	data, err := json.Marshal(out)
	if err != nil {
		return nil, fmt.Errorf("marshal preference extraction evidence: %w", err)
	}
	return json.RawMessage(data), nil
}
