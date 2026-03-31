// Package chat orchestrates the LLM chat pipeline:
// user message → conversation understanding → (optional) code generation → validated response.
package chat

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
)

// defaultCoreFiles are used when the chat LLM does not return relevant_files
// or when all returned paths are filtered out.
var defaultCoreFiles = []string{
	"src/Composition.tsx",
	"src/timeline-data.ts",
	"src/Root.tsx",
}

// Result holds the outcome of a chat interaction.
type Result struct {
	// Chat is always present (the understanding LLM response).
	Chat *llm.ChatResponse

	// Code is present only when Chat.ResponseType == "code_request" and code generation succeeded.
	Code *llm.CodeResponse
}

// Service orchestrates the chat → (optional) codegen pipeline.
type Service struct {
	client llm.Client
	log    *slog.Logger
}

// NewService creates a new chat service.
func NewService(client llm.Client, log *slog.Logger) *Service {
	return &Service{client: client, log: log}
}

// Run executes the full chat pipeline synchronously (non-streaming).
// 1. Calls the conversation understanding LLM
// 2. If code_request, calls the code generation LLM
// 3. Validates all LLM outputs
func (s *Service) Run(ctx context.Context, req llm.ChatRequest) (*Result, error) {
	start := time.Now()
	s.log.Info("chat pipeline start",
		"user_id", req.UserID,
		"project_id", req.ProjectID,
		"workspace_files", len(req.Workspace.Files),
	)

	// Step 1: Conversation understanding
	chatMessages := llm.BuildChatMessages(req.Workspace, req.UserMessage)
	raw, err := s.client.Complete(ctx, llm.RoleChat, chatMessages)
	if err != nil {
		return nil, fmt.Errorf("chat llm call: %w", err)
	}

	chatResp, err := llm.ValidateChatResponse(raw)
	if err != nil {
		// Retry once with a correction prompt
		s.log.Warn("chat response validation failed, retrying", "error", err)
		retryMessages := make([]llm.Message, len(chatMessages), len(chatMessages)+2)
		copy(retryMessages, chatMessages)
		retryMessages = append(retryMessages,
			llm.Message{Role: "assistant", Content: raw},
			llm.Message{Role: "user", Content: "出力が不正です。有効なJSONのみを出力してください。前後に説明文を含めないでください。"},
		)
		raw, err = s.client.Complete(ctx, llm.RoleChat, retryMessages)
		if err != nil {
			return nil, fmt.Errorf("chat llm retry call: %w", err)
		}
		chatResp, err = llm.ValidateChatResponse(raw)
		if err != nil {
			return nil, fmt.Errorf("chat response validation after retry: %w", err)
		}
	}

	result := &Result{Chat: chatResp}

	s.log.Info("chat understanding done",
		"response_type", chatResp.ResponseType,
		"duration_ms", time.Since(start).Milliseconds(),
	)

	// Step 2: Code generation (only for code_request)
	if chatResp.ResponseType != llm.ResponseTypeCodeRequest {
		return result, nil
	}

	// Determine relevant files with fallback
	relevantFiles := resolveRelevantFiles(chatResp.RelevantFiles, req.Workspace)
	s.log.Info("relevant files resolved",
		"relevant_files_count", len(relevantFiles),
		"relevant_files", relevantFiles,
	)

	codeMessages := llm.BuildCodeMessages(req.Workspace, chatResp.Requirements, relevantFiles)
	codeRaw, err := s.client.Complete(ctx, llm.RoleCode, codeMessages)
	if err != nil {
		return nil, fmt.Errorf("code llm call: %w", err)
	}

	codeResp, err := llm.ValidateCodeResponse(codeRaw)
	if err != nil {
		// Retry once
		s.log.Warn("code response validation failed, retrying", "error", err)
		retryMessages := make([]llm.Message, len(codeMessages), len(codeMessages)+2)
		copy(retryMessages, codeMessages)
		retryMessages = append(retryMessages,
			llm.Message{Role: "assistant", Content: codeRaw},
			llm.Message{Role: "user", Content: "出力が不正です。有効なJSONのみを出力してください。禁止APIを使わないでください。"},
		)
		codeRaw, err = s.client.Complete(ctx, llm.RoleCode, retryMessages)
		if err != nil {
			return nil, fmt.Errorf("code llm retry call: %w", err)
		}
		codeResp, err = llm.ValidateCodeResponse(codeRaw)
		if err != nil {
			return nil, fmt.Errorf("code response validation after retry: %w", err)
		}
	}

	result.Code = codeResp

	s.log.Info("code generation done",
		"files_count", len(codeResp.Files),
		"duration_ms", time.Since(start).Milliseconds(),
	)

	return result, nil
}

// resolveRelevantFiles applies fallback strategy for relevant files selection.
// 1. If chatRelevantFiles is empty → use defaultCoreFiles
// 2. Filter to only files that exist in the workspace
// 3. If filtered result is empty → use defaultCoreFiles
func resolveRelevantFiles(chatRelevantFiles []string, ws llm.WorkspaceContext) []string {
	if len(chatRelevantFiles) == 0 {
		return defaultCoreFiles
	}

	filtered := filterExistingFiles(ws, chatRelevantFiles)
	if len(filtered) == 0 {
		return defaultCoreFiles
	}
	return filtered
}

// filterExistingFiles returns only the paths that exist in the workspace.
func filterExistingFiles(ws llm.WorkspaceContext, paths []string) []string {
	existing := make(map[string]bool, len(ws.Files))
	for _, f := range ws.Files {
		existing[f.Path] = true
	}

	result := make([]string, 0, len(paths))
	for _, p := range paths {
		if existing[p] {
			result = append(result, p)
		}
	}
	return result
}
