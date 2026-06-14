// Package chat orchestrates the conversation understanding step.
//
// Code generation runs separately in the codegen package as an asynchronous
// job; this service is responsible only for classifying the user message
// (chat_reply / needs_clarification / code_request) and producing the
// requirements payload that the codegen worker later consumes.
package chat

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
)

// llmCallTimeout は chat 理解 LLM 呼び出し 1 回あたりのタイムアウト。
// 親 ctx に依存させると、SSE クライアント切断のような外部要因で
// 動いている LLM 呼び出しが即座に巻き込まれてしまうため、
// Service 側で独自の上限を持つ。
const llmCallTimeout = 60 * time.Second

// Result holds the outcome of the chat understanding LLM call.
type Result struct {
	Chat *llm.ChatResponse
}

// Service runs the conversation understanding LLM synchronously.
type Service struct {
	client llm.Client
	log    *slog.Logger
}

// NewService creates a new chat service.
func NewService(client llm.Client, log *slog.Logger) *Service {
	return &Service{client: client, log: log}
}

// Run executes the chat understanding LLM and validates the response.
// On validation failure it retries once with a correction prompt.
func (s *Service) Run(ctx context.Context, req llm.ChatRequest) (*Result, error) {
	start := time.Now()
	s.log.Info("chat pipeline start",
		"user_id", req.UserID,
		"project_id", req.ProjectID,
		"workspace_files", len(req.Workspace.Files),
	)

	chatMessages := llm.BuildChatMessages(req.Workspace, req.UserMessage, req.Preferences)
	callCtx, cancel := context.WithTimeout(ctx, llmCallTimeout)
	raw, err := s.client.Complete(callCtx, llm.RoleChat, chatMessages)
	cancel()
	if err != nil {
		return nil, fmt.Errorf("chat llm call: %w", err)
	}

	chatResp, err := llm.ValidateChatResponse(raw)
	if err != nil {
		s.log.Warn("chat response validation failed, retrying", "error", err)
		retryMessages := make([]llm.Message, len(chatMessages), len(chatMessages)+2)
		copy(retryMessages, chatMessages)
		retryMessages = append(retryMessages,
			llm.Message{Role: "assistant", Content: raw},
			llm.Message{Role: "user", Content: "出力が不正です。有効なJSONのみを出力してください。前後に説明文を含めないでください。"},
		)
		retryCtx, retryCancel := context.WithTimeout(ctx, llmCallTimeout)
		raw, err = s.client.Complete(retryCtx, llm.RoleChat, retryMessages)
		retryCancel()
		if err != nil {
			return nil, fmt.Errorf("chat llm retry call: %w", err)
		}
		chatResp, err = llm.ValidateChatResponse(raw)
		if err != nil {
			return nil, fmt.Errorf("chat response validation after retry: %w", err)
		}
	}

	s.log.Info("chat understanding done",
		"response_type", chatResp.ResponseType,
		"duration_ms", time.Since(start).Milliseconds(),
	)

	return &Result{Chat: chatResp}, nil
}

// RunStream executes the chat understanding LLM in streaming mode.
// Each delta chunk is passed to onDelta as it arrives (ignored when nil).
// The full accumulated text is validated once the stream ends.
func (s *Service) RunStream(ctx context.Context, req llm.ChatRequest, onDelta func(string)) (*Result, error) {
	chatMessages := llm.BuildChatMessages(req.Workspace, req.UserMessage, req.Preferences)
	callCtx, cancel := context.WithTimeout(ctx, llmCallTimeout)
	defer cancel()

	ch, err := s.client.Stream(callCtx, llm.RoleChat, chatMessages)
	if err != nil {
		return nil, fmt.Errorf("chat stream llm call: %w", err)
	}

	var full string
	for ev := range ch {
		if ev.Delta != "" {
			if onDelta != nil {
				onDelta(ev.Delta)
			}
			full += ev.Delta
		}
	}

	chatResp, err := llm.ValidateChatResponse(full)
	if err != nil {
		return nil, fmt.Errorf("chat stream response validation: %w", err)
	}

	return &Result{Chat: chatResp}, nil
}
