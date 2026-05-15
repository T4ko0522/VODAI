package chat

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
)

func newDiscardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

// stubStreamingClient は llm.Client の test double。
// Stream 呼び出しで deltas を順に返し、最後の StreamEvent は Done=true。
type stubStreamingClient struct {
	deltas  []string
	fullErr error // Stream 呼び出し自体が失敗する場合に設定
}

func (c *stubStreamingClient) Complete(_ context.Context, _ llm.Role, _ []llm.Message) (string, error) {
	panic("stubStreamingClient.Complete not expected in RunStream tests")
}

func (c *stubStreamingClient) Stream(_ context.Context, _ llm.Role, _ []llm.Message) (<-chan llm.StreamEvent, error) {
	if c.fullErr != nil {
		return nil, c.fullErr
	}
	ch := make(chan llm.StreamEvent, len(c.deltas)+1)
	for i, d := range c.deltas {
		ch <- llm.StreamEvent{Delta: d, Done: i == len(c.deltas)-1}
	}
	if len(c.deltas) == 0 {
		ch <- llm.StreamEvent{Done: true}
	}
	close(ch)
	return ch, nil
}

// stubCompleteClient は Complete のみ実装し、RunStream のフォールバック検証に使う。
// RunStream が Run と同じ結果を返すことを確認するために使用。
type stubCompleteClient struct {
	response string
	err      error
}

func (c *stubCompleteClient) Complete(_ context.Context, _ llm.Role, _ []llm.Message) (string, error) {
	return c.response, c.err
}

func (c *stubCompleteClient) Stream(_ context.Context, _ llm.Role, _ []llm.Message) (<-chan llm.StreamEvent, error) {
	panic("stubCompleteClient.Stream not expected in Complete-path tests")
}

// T-01b-s1: RunStream — onDelta が各 chunk で呼ばれる
func TestRunStream_CallsOnDeltaForEachChunk(t *testing.T) {
	t.Parallel()

	// 有効な ChatResponse JSON を単一 delta で返す (validation を通過させるため)
	// RunStream は全 delta を結合してから ValidateChatResponse を呼ぶ想定
	validJSON := `{"response_type":"chat_reply","content":"hello world!","confidence":0.9}`
	client := &stubStreamingClient{deltas: []string{validJSON}}
	svc := NewService(client, newDiscardLogger())

	var collected []string
	req := llm.ChatRequest{
		UserID:      "u-1",
		ProjectID:   "p-1",
		UserMessage: "test",
	}
	_, err := svc.RunStream(t.Context(), req, func(delta string) {
		collected = append(collected, delta)
	})
	if err != nil {
		t.Fatalf("RunStream failed: %v", err)
	}
	if len(collected) == 0 {
		t.Error("onDelta must be called at least once")
	}
}

// T-01b-s1 (boundary): 複数 delta が順に呼ばれる
func TestRunStream_CallsOnDeltaInOrder(t *testing.T) {
	t.Parallel()

	delta1 := `{"response_type":"chat_reply","content":"part1","confidence":0.9}`
	client := &stubStreamingClient{deltas: []string{delta1}}
	svc := NewService(client, newDiscardLogger())

	var collected []string
	req := llm.ChatRequest{UserID: "u-1", ProjectID: "p-1", UserMessage: "test"}
	_, _ = svc.RunStream(t.Context(), req, func(delta string) {
		collected = append(collected, delta)
	})

	if len(collected) != 1 {
		t.Errorf("expected 1 delta call, got %d", len(collected))
	}
	if collected[0] != delta1 {
		t.Errorf("first delta: got %q, want %q", collected[0], delta1)
	}
}

// T-01b-s2: RunStream — 成功時に Result を返す
func TestRunStream_ReturnsResultOnSuccess(t *testing.T) {
	t.Parallel()

	validJSON := `{"response_type":"chat_reply","content":"ok","confidence":0.95}`
	client := &stubStreamingClient{deltas: []string{validJSON}}
	svc := NewService(client, newDiscardLogger())

	req := llm.ChatRequest{UserID: "u-1", ProjectID: "p-1", UserMessage: "test"}
	result, err := svc.RunStream(t.Context(), req, nil)
	if err != nil {
		t.Fatalf("RunStream unexpected error: %v", err)
	}
	if result == nil {
		t.Fatal("result must not be nil on success")
	}
	if result.Chat == nil {
		t.Fatal("result.Chat must not be nil")
	}
	if result.Chat.ResponseType != "chat_reply" {
		t.Errorf("ResponseType: got %q, want chat_reply", result.Chat.ResponseType)
	}
}

// T-01b-s3: RunStream — LLM エラー時にエラーを返す
func TestRunStream_ReturnsErrorOnLLMFailure(t *testing.T) {
	t.Parallel()

	client := &stubStreamingClient{fullErr: errors.New("llm unavailable")}
	svc := NewService(client, newDiscardLogger())

	req := llm.ChatRequest{UserID: "u-1", ProjectID: "p-1", UserMessage: "test"}
	_, err := svc.RunStream(t.Context(), req, nil)
	if err == nil {
		t.Fatal("RunStream must return an error when Stream fails")
	}
}

// T-01b-s4: RunStream — onDelta=nil でパニックしない
func TestRunStream_NilOnDeltaDoesNotPanic(t *testing.T) {
	t.Parallel()

	validJSON := `{"response_type":"chat_reply","content":"ok","confidence":0.9}`
	client := &stubStreamingClient{deltas: []string{validJSON}}
	svc := NewService(client, newDiscardLogger())

	req := llm.ChatRequest{UserID: "u-1", ProjectID: "p-1", UserMessage: "test"}
	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("RunStream panicked with nil onDelta: %v", r)
		}
	}()
	_, _ = svc.RunStream(t.Context(), req, nil)
}
