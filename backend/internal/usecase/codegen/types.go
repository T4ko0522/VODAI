// Package codegen executes the code generation LLM step as an asynchronous job.
//
// The chat understanding LLM runs synchronously inside the chat HTTP handler.
// When it returns response_type=code_request, the handler enqueues a codegen
// job whose Input is unmarshalled into JobInput and whose Output (the code LLM
// response) is persisted to Redis under a short-lived key for the frontend to
// poll.
package codegen

import (
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
)

// JobInput is the JSON payload stored in render_jobs.input for codegen jobs.
//
// Workspace is captured at the moment the user message arrives so the
// background worker generates code against the same files the chat LLM saw.
// AssistantMessageID links this job back to the chat_messages row so the
// result consumer can publish lifecycle events to the correct SSE channel.
type JobInput struct {
	UserID             string               `json:"user_id"`
	ProjectID          string               `json:"project_id"`
	Workspace          llm.WorkspaceContext `json:"workspace"`
	Requirements       llm.Requirements     `json:"requirements"`
	RelevantFiles      []string             `json:"relevant_files"`
	AssistantMessageID string               `json:"assistant_message_id,omitempty"`
}

// JobOutput is the validated code LLM response written back to Redis after
// the worker finishes. It mirrors llm.CodeResponse so the frontend can apply
// the changes directly without an extra schema layer.
type JobOutput struct {
	Files       []llm.FileChange `json:"files"`
	Explanation string           `json:"explanation"`
}
