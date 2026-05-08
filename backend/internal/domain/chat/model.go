// Package chat defines the conversation and message domain types.
//
// Storage of message bodies lives in `internal/infra/miniostore`; this package
// only describes the structured rows persisted in Postgres alongside their
// status state machine (pending → streaming → completed/failed).
package chat

import (
	"encoding/json"
	"time"
)

// Role represents who authored a chat message.
type Role string

const (
	RoleUser      Role = "user"
	RoleAssistant Role = "assistant"
	RoleSystem    Role = "system"
)

// MessageStatus tracks the assistant message lifecycle. User and system
// messages are inserted with StatusCompleted directly.
//
//	StatusPending    — row inserted, worker not yet started streaming
//	StatusStreaming  — worker is publishing chunks to the SSE Pub/Sub channel
//	StatusCompleted  — final body has been written to Storage and pointed to
//	StatusFailed     — LLM call or validation gave up after retries
type MessageStatus string

const (
	StatusPending   MessageStatus = "pending"
	StatusStreaming MessageStatus = "streaming"
	StatusCompleted MessageStatus = "completed"
	StatusFailed    MessageStatus = "failed"
)

// Conversation is a chat thread that belongs to one (user, project).
//
// `LastMessageAt` is the anchor for the 7-day TTL reaper; the DB trigger
// installed in migration 00023 keeps it in sync with new chat_messages rows.
type Conversation struct {
	ID            string    `json:"id"`
	UserID        string    `json:"user_id"`
	ProjectID     string    `json:"project_id"`
	Title         string    `json:"title"`
	MessageCount  int       `json:"message_count"`
	LastMessageAt time.Time `json:"last_message_at"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
}

// JobInput is the payload stored in `render_jobs.input` for a
// `chat_understanding` job. The worker decodes this when it claims the
// job, then resolves the conversation history from DB+Storage on its own
// to keep the input compact.
type JobInput struct {
	UserID             string          `json:"user_id"`
	ProjectID          string          `json:"project_id"`
	ConversationID     string          `json:"conversation_id"`
	AssistantMessageID string          `json:"assistant_message_id"`
	UserMessage        string          `json:"user_message"`
	Workspace          json.RawMessage `json:"workspace"`
}

// Message is a single row in chat_messages.
//
// `ContentStorageKey` points into MinIO when status=completed. While pending
// or streaming both `LegacyContent` and `ContentStorageKey` are NULL because
// the worker has not finalised the body yet. Callers should read the body
// from Storage via `ContentStorageKey`; `LegacyContent` is a read-only
// fallback for pre-00023 rows whose body still lives in the DB column.
type Message struct {
	ID                string          `json:"id"`
	UserID            string          `json:"user_id"`
	ConversationID    string          `json:"conversation_id"`
	Role              Role            `json:"role"`
	Status            MessageStatus   `json:"status"`
	Attempt           int             `json:"attempt"`
	LegacyContent     *string         `json:"-"`
	ContentStorageKey *string         `json:"content_storage_key"`
	Metadata          json.RawMessage `json:"metadata"`
	CreatedAt         time.Time       `json:"created_at"`
	UpdatedAt         time.Time       `json:"updated_at"`
}
