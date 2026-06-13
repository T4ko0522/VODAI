package preference

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

type recordingMessageLister struct {
	calls int
	out   []chat.Message
	err   error
}

func (r *recordingMessageLister) ListCompletedSince(
	_ context.Context,
	_ string,
	_ time.Time,
	_ int,
) ([]chat.Message, error) {
	r.calls++
	if r.err != nil {
		return nil, r.err
	}
	return r.out, nil
}

type recordingBodyLoader struct {
	calls    int
	payloads map[string]miniostore.ChatPayload
	err      error
}

func (r *recordingBodyLoader) Get(_ context.Context, key string) (miniostore.ChatPayload, error) {
	r.calls++
	if r.err != nil {
		return miniostore.ChatPayload{}, r.err
	}
	payload, ok := r.payloads[key]
	if !ok {
		return miniostore.ChatPayload{}, errors.New("missing payload")
	}
	return payload, nil
}

type recordingPreferenceWriter struct {
	upsertCalls int
	sweepCalls  int
	inputs      []postgres.PreferenceUpsertInput
	upsertErr   error
	sweepErr    error
}

func (r *recordingPreferenceWriter) UpsertByKey(_ context.Context, in postgres.PreferenceUpsertInput) (bool, error) {
	r.upsertCalls++
	r.inputs = append(r.inputs, in)
	if r.upsertErr != nil {
		return false, r.upsertErr
	}
	return true, nil
}

func (r *recordingPreferenceWriter) SweepLowWeight(_ context.Context, _ string) (int, error) {
	r.sweepCalls++
	if r.sweepErr != nil {
		return 0, r.sweepErr
	}
	return 0, nil
}

type recordingCursorStore struct {
	dueCalls      int
	advanceCalls  int
	dueUsers      []postgres.DueUser
	advancedUser  string
	advancedWater time.Time
	dueErr        error
	advanceErr    error
}

func (r *recordingCursorStore) DueUsers(_ context.Context, _ time.Duration, _ int) ([]postgres.DueUser, error) {
	r.dueCalls++
	if r.dueErr != nil {
		return nil, r.dueErr
	}
	return r.dueUsers, nil
}

func (r *recordingCursorStore) Advance(_ context.Context, userID string, watermark time.Time) error {
	r.advanceCalls++
	r.advancedUser = userID
	r.advancedWater = watermark
	return r.advanceErr
}

type recordingCompleter struct {
	calls    int
	role     llm.Role
	messages []llm.Message
	raw      string
	err      error
}

func (r *recordingCompleter) Complete(_ context.Context, role llm.Role, messages []llm.Message) (string, error) {
	r.calls++
	r.role = role
	r.messages = messages
	if r.err != nil {
		return "", r.err
	}
	return r.raw, nil
}

func newTestLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func TestExtractAllHappyPath(t *testing.T) {
	t.Parallel()

	watermark := time.Date(2026, 6, 13, 12, 0, 0, 0, time.UTC)
	key := "body-1"
	cursors := &recordingCursorStore{dueUsers: []postgres.DueUser{{
		UserID:    "user-1",
		Since:     watermark.Add(-time.Hour),
		Watermark: watermark,
	}}}
	messages := &recordingMessageLister{out: []chat.Message{{
		ID:                "msg-1",
		UserID:            "user-1",
		ConversationID:    "conv-1",
		Role:              chat.RoleUser,
		Status:            chat.StatusCompleted,
		ContentStorageKey: &key,
	}}}
	storage := &recordingBodyLoader{payloads: map[string]miniostore.ChatPayload{
		key: {Content: "テロップは白が好き"},
	}}
	writer := &recordingPreferenceWriter{}
	completer := &recordingCompleter{
		raw: `{"preferences":[{"key":"subtitle.color","title":"白いテロップを好む","content":"テロップ色に白を指定している","value":{"value":"#ffffff"},"tags":["テロップ"],"confidence":0.8}]}`,
	}

	extractor := NewExtractor(messages, storage, writer, cursors, completer, newTestLogger())
	extractor.extractAll(t.Context())

	if completer.calls != 1 {
		t.Fatalf("Complete calls: got %d, want 1", completer.calls)
	}
	if completer.role != llm.RoleChat {
		t.Errorf("Complete role: got %s, want %s", completer.role, llm.RoleChat)
	}
	if writer.upsertCalls != 1 {
		t.Fatalf("UpsertByKey calls: got %d, want 1", writer.upsertCalls)
	}
	if writer.inputs[0].Key != "subtitle.color" {
		t.Errorf("upsert key: got %q", writer.inputs[0].Key)
	}
	if !json.Valid(writer.inputs[0].Evidence) {
		t.Errorf("evidence must be valid JSON: %s", string(writer.inputs[0].Evidence))
	}
	if writer.sweepCalls != 1 {
		t.Errorf("SweepLowWeight calls: got %d, want 1", writer.sweepCalls)
	}
	if cursors.advanceCalls != 1 {
		t.Fatalf("Advance calls: got %d, want 1", cursors.advanceCalls)
	}
	if !cursors.advancedWater.Equal(watermark) {
		t.Errorf("advanced watermark: got %s, want %s", cursors.advancedWater, watermark)
	}
}

func TestExtractUserNoMessagesAdvancesWithoutComplete(t *testing.T) {
	t.Parallel()

	watermark := time.Date(2026, 6, 13, 12, 0, 0, 0, time.UTC)
	cursors := &recordingCursorStore{}
	messages := &recordingMessageLister{}
	writer := &recordingPreferenceWriter{}
	completer := &recordingCompleter{}
	extractor := NewExtractor(messages, &recordingBodyLoader{}, writer, cursors, completer, newTestLogger())

	err := extractor.extractUser(t.Context(), postgres.DueUser{
		UserID:    "user-1",
		Since:     watermark.Add(-time.Hour),
		Watermark: watermark,
	})
	if err != nil {
		t.Fatalf("extractUser returned error: %v", err)
	}
	if completer.calls != 0 {
		t.Errorf("Complete calls: got %d, want 0", completer.calls)
	}
	if cursors.advanceCalls != 1 {
		t.Fatalf("Advance calls: got %d, want 1", cursors.advanceCalls)
	}
	if !cursors.advancedWater.Equal(watermark) {
		t.Errorf("advanced watermark: got %s, want %s", cursors.advancedWater, watermark)
	}
}

func TestExtractUserCompleteErrorDoesNotWriteOrAdvance(t *testing.T) {
	t.Parallel()

	key := "body-1"
	messages := &recordingMessageLister{out: []chat.Message{{
		ID:                "msg-1",
		ConversationID:    "conv-1",
		Role:              chat.RoleUser,
		ContentStorageKey: &key,
	}}}
	storage := &recordingBodyLoader{payloads: map[string]miniostore.ChatPayload{
		key: {Content: "テロップは白"},
	}}
	writer := &recordingPreferenceWriter{}
	cursors := &recordingCursorStore{}
	completer := &recordingCompleter{err: errors.New("llm down")}
	extractor := NewExtractor(messages, storage, writer, cursors, completer, newTestLogger())

	err := extractor.extractUser(t.Context(), postgres.DueUser{UserID: "user-1", Watermark: time.Now().UTC()})
	if err == nil {
		t.Fatal("extractUser must return error")
	}
	if writer.upsertCalls != 0 {
		t.Errorf("UpsertByKey calls: got %d, want 0", writer.upsertCalls)
	}
	if cursors.advanceCalls != 0 {
		t.Errorf("Advance calls: got %d, want 0", cursors.advanceCalls)
	}
}

func TestExtractUserParseErrorDoesNotAdvance(t *testing.T) {
	t.Parallel()

	key := "body-1"
	messages := &recordingMessageLister{out: []chat.Message{{
		ID:                "msg-1",
		ConversationID:    "conv-1",
		Role:              chat.RoleUser,
		ContentStorageKey: &key,
	}}}
	storage := &recordingBodyLoader{payloads: map[string]miniostore.ChatPayload{
		key: {Content: "テロップは白"},
	}}
	writer := &recordingPreferenceWriter{}
	cursors := &recordingCursorStore{}
	completer := &recordingCompleter{raw: `{"preferences":[`}
	extractor := NewExtractor(messages, storage, writer, cursors, completer, newTestLogger())

	err := extractor.extractUser(t.Context(), postgres.DueUser{UserID: "user-1", Watermark: time.Now().UTC()})
	if err == nil {
		t.Fatal("extractUser must return error")
	}
	if writer.upsertCalls != 0 {
		t.Errorf("UpsertByKey calls: got %d, want 0", writer.upsertCalls)
	}
	if cursors.advanceCalls != 0 {
		t.Errorf("Advance calls: got %d, want 0", cursors.advanceCalls)
	}
}

func TestRunStopsOnContextCancel(t *testing.T) {
	t.Parallel()

	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	done := make(chan struct{})
	extractor := NewExtractor(nil, nil, nil, nil, nil, newTestLogger())
	go func() {
		extractor.Run(ctx)
		close(done)
	}()

	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("Run did not stop after context cancellation")
	}
}
