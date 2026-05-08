package codegen

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
)

// llmCallTimeout は code 生成 LLM 呼び出し 1 回あたりのタイムアウト。
// 親 ctx に依存させると、worker のシャットダウンや別のクライアント
// 切断の都合で動いている LLM 呼び出しが即座に巻き込まれてしまうため、
// Service 側で独自の上限を持つ。code 生成は chat より長めに取る。
const llmCallTimeout = 120 * time.Second

// defaultCoreFiles are used when the chat LLM did not return relevant_files
// or all of them were filtered out before being persisted into JobInput.
// Mirrors the previous synchronous fallback in chat.Service.
var defaultCoreFiles = []string{
	"src/Composition.tsx",
	"src/timeline-data.ts",
	"src/Root.tsx",
}

// Service runs the code generation LLM step in isolation. It is invoked by
// the worker after dequeuing a codegen job; it has no responsibility for
// chat understanding or job lifecycle.
type Service struct {
	client llm.Client
	log    *slog.Logger
}

// NewService constructs a codegen service backed by the given LLM client.
func NewService(client llm.Client, log *slog.Logger) *Service {
	return &Service{client: client, log: log}
}

// Run executes the code LLM, validates the response, and retries once on a
// validation failure. The returned JobOutput is what gets stored in Redis
// for the frontend to poll.
func (s *Service) Run(ctx context.Context, in JobInput) (*JobOutput, error) {
	start := time.Now()

	relevantFiles := resolveRelevantFiles(in.RelevantFiles, in.Workspace)
	s.log.Info("codegen job start",
		"user_id", in.UserID,
		"project_id", in.ProjectID,
		"workspace_files", len(in.Workspace.Files),
		"relevant_files_count", len(relevantFiles),
		"relevant_files", relevantFiles,
	)

	messages := llm.BuildCodeMessages(in.Workspace, &in.Requirements, relevantFiles)
	callCtx, cancel := context.WithTimeout(ctx, llmCallTimeout)
	raw, err := s.client.Complete(callCtx, llm.RoleCode, messages)
	cancel()
	if err != nil {
		return nil, fmt.Errorf("code llm call: %w", err)
	}

	resp, err := llm.ValidateCodeResponse(raw)
	if err != nil {
		s.log.Warn("code response validation failed, retrying", "error", err)
		retryMessages := make([]llm.Message, len(messages), len(messages)+2)
		copy(retryMessages, messages)
		retryMessages = append(retryMessages,
			llm.Message{Role: "assistant", Content: raw},
			llm.Message{Role: "user", Content: "出力が不正です。有効なJSONのみを出力してください。禁止APIを使わないでください。"},
		)
		retryCtx, retryCancel := context.WithTimeout(ctx, llmCallTimeout)
		raw, err = s.client.Complete(retryCtx, llm.RoleCode, retryMessages)
		retryCancel()
		if err != nil {
			return nil, fmt.Errorf("code llm retry call: %w", err)
		}
		resp, err = llm.ValidateCodeResponse(raw)
		if err != nil {
			return nil, fmt.Errorf("code response validation after retry: %w", err)
		}
	}

	s.log.Info("codegen job done",
		"files_count", len(resp.Files),
		"duration_ms", time.Since(start).Milliseconds(),
	)

	return &JobOutput{
		Files:       resp.Files,
		Explanation: resp.Explanation,
	}, nil
}

// resolveRelevantFiles applies the same fallback strategy the synchronous
// chat pipeline used: empty / all-filtered → default core files.
func resolveRelevantFiles(chatRelevantFiles []string, ws llm.WorkspaceContext) []string {
	if len(chatRelevantFiles) == 0 {
		return defaultCoreFiles
	}

	existing := make(map[string]bool, len(ws.Files))
	for _, f := range ws.Files {
		existing[f.Path] = true
	}

	filtered := make([]string, 0, len(chatRelevantFiles))
	for _, p := range chatRelevantFiles {
		if existing[p] {
			filtered = append(filtered, p)
		}
	}
	if len(filtered) == 0 {
		return defaultCoreFiles
	}
	return filtered
}
