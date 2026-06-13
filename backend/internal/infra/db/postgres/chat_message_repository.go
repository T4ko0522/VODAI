package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
)

// ChatMessageRepository persists chat_messages rows.
//
// Like ConversationRepository, ownership filtering is enforced at the
// application layer (user_id = ?). Body content lives in MinIO; this repo
// handles only the structured row metadata.
type ChatMessageRepository struct {
	db *sql.DB
}

func NewChatMessageRepository(db *sql.DB) *ChatMessageRepository {
	return &ChatMessageRepository{db: db}
}

// InsertUserMessage appends a user-authored message that is already
// finalized (status=completed). The body has been written to Storage and
// `contentStorageKey` points at it. The caller supplies the id so the
// Storage key (which embeds the message id) can be computed before the
// row exists.
func (r *ChatMessageRepository) InsertUserMessage(
	ctx context.Context,
	id, userID, conversationID, contentStorageKey string,
) (chat.Message, error) {
	const q = `
INSERT INTO chat_messages (id, user_id, conversation_id, role, status, content_storage_key, metadata)
SELECT $1, $2, $3, 'user', 'completed', $4, '{}'::jsonb
FROM conversations
WHERE id = $3 AND user_id = $2 AND deleted_at IS NULL
FOR SHARE
RETURNING id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
`
	out, err := scanChatMessage(r.db.QueryRowContext(ctx, q, id, userID, conversationID, contentStorageKey))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Message{}, ErrNotFound
		}
		return chat.Message{}, fmt.Errorf("insert user message: %w", err)
	}
	return out, nil
}

// InsertPendingAssistantMessage allocates the assistant message row before
// the worker has produced any content. The caller supplies the id so the
// frontend can subscribe to its SSE stream as soon as the API responds.
func (r *ChatMessageRepository) InsertPendingAssistantMessage(
	ctx context.Context,
	id, userID, conversationID string,
) (chat.Message, error) {
	const q = `
INSERT INTO chat_messages (id, user_id, conversation_id, role, status, metadata)
SELECT $1, $2, $3, 'assistant', 'pending', '{}'::jsonb
FROM conversations
WHERE id = $3 AND user_id = $2 AND deleted_at IS NULL
FOR SHARE
RETURNING id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
`
	out, err := scanChatMessage(r.db.QueryRowContext(ctx, q, id, userID, conversationID))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Message{}, ErrNotFound
		}
		return chat.Message{}, fmt.Errorf("insert pending assistant message: %w", err)
	}
	return out, nil
}

// MarkStreaming flips the row from pending to streaming, increments attempt,
// and is idempotent: repeated calls advance the attempt counter, so the
// status state machine cannot regress.
func (r *ChatMessageRepository) MarkStreaming(ctx context.Context, id string) (chat.Message, error) {
	const q = `
UPDATE chat_messages
   SET status = 'streaming',
       attempt = attempt + 1
 WHERE id = $1 AND status IN ('pending', 'streaming', 'failed')
RETURNING id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
`
	out, err := scanChatMessage(r.db.QueryRowContext(ctx, q, id))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Message{}, ErrNotFound
		}
		return chat.Message{}, fmt.Errorf("mark streaming: %w", err)
	}
	return out, nil
}

// MarkCompleted finalises the assistant message after the worker has
// written the body to Storage. metadata may carry response_type, tokens,
// model, etc. expectedAttempt scopes the update to the specific retry
// generation that produced the body, so a delayed result from an older
// attempt cannot overwrite the current state. The status guard further
// limits the update to in-flight rows and returns ErrNotFound for any
// stale or already-terminal state.
func (r *ChatMessageRepository) MarkCompleted(
	ctx context.Context,
	id string,
	expectedAttempt int,
	contentStorageKey string,
	metadata json.RawMessage,
) (chat.Message, error) {
	if len(metadata) == 0 {
		metadata = json.RawMessage(`{}`)
	}
	const q = `
UPDATE chat_messages
   SET status = 'completed',
       content_storage_key = $2,
       metadata = $3
 WHERE id = $1 AND attempt = $4 AND status = 'streaming'
RETURNING id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
`
	out, err := scanChatMessage(r.db.QueryRowContext(ctx, q, id, contentStorageKey, metadata, expectedAttempt))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Message{}, ErrNotFound
		}
		return chat.Message{}, fmt.Errorf("mark completed: %w", err)
	}
	return out, nil
}

// MarkFailed records the terminal failure for a message. metadata should
// include `error` and `error_code` so the frontend can surface the cause.
// expectedAttempt scopes the update to the failing retry generation, so a
// delayed failure cannot overwrite a newer attempt that is already running
// or has succeeded. The status guard limits the transition to in-flight
// rows; stale or already-terminal states return ErrNotFound.
func (r *ChatMessageRepository) MarkFailed(
	ctx context.Context,
	id string,
	expectedAttempt int,
	metadata json.RawMessage,
) (chat.Message, error) {
	if len(metadata) == 0 {
		metadata = json.RawMessage(`{}`)
	}
	const q = `
UPDATE chat_messages
   SET status = 'failed',
       metadata = $2
 WHERE id = $1 AND attempt = $3 AND status IN ('pending', 'streaming')
RETURNING id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
`
	out, err := scanChatMessage(r.db.QueryRowContext(ctx, q, id, metadata, expectedAttempt))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Message{}, ErrNotFound
		}
		return chat.Message{}, fmt.Errorf("mark failed: %w", err)
	}
	return out, nil
}

// GetByID fetches a message scoped to userID for ownership.
func (r *ChatMessageRepository) GetByID(ctx context.Context, id, userID string) (chat.Message, error) {
	const q = `
SELECT id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
FROM chat_messages
WHERE id = $1 AND user_id = $2
`
	out, err := scanChatMessage(r.db.QueryRowContext(ctx, q, id, userID))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Message{}, ErrNotFound
		}
		return chat.Message{}, fmt.Errorf("get message: %w", err)
	}
	return out, nil
}

// MergeMetadata は既存 metadata に patch を jsonb || で浅くマージする。
func (r *ChatMessageRepository) MergeMetadata(ctx context.Context, id, userID string, patch json.RawMessage) (chat.Message, error) {
	if len(patch) == 0 {
		patch = json.RawMessage(`{}`)
	}
	const q = `
UPDATE chat_messages
   SET metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb,
       updated_at = now()
 WHERE id = $1 AND user_id = $2
RETURNING id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
`
	out, err := scanChatMessage(r.db.QueryRowContext(ctx, q, id, userID, patch))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Message{}, ErrNotFound
		}
		return chat.Message{}, fmt.Errorf("merge message metadata: %w", err)
	}
	return out, nil
}

// PrecedingUserMessage は同一 conversation 内で before より前の直近 completed user message を返す。
func (r *ChatMessageRepository) PrecedingUserMessage(
	ctx context.Context,
	conversationID, userID string,
	before time.Time,
) (chat.Message, error) {
	const q = `
SELECT id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
FROM chat_messages
WHERE conversation_id = $1
  AND user_id = $2
  AND role = 'user'
  AND status = 'completed'
  AND created_at < $3
ORDER BY created_at DESC
LIMIT 1
`
	out, err := scanChatMessage(r.db.QueryRowContext(ctx, q, conversationID, userID, before))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Message{}, ErrNotFound
		}
		return chat.Message{}, fmt.Errorf("get preceding user message: %w", err)
	}
	return out, nil
}

// ListByConversation returns messages in chronological order. The caller
// is responsible for fetching message bodies from Storage using
// `content_storage_key`. `LegacyContent` is populated only to serve
// pre-00023 rows whose body still lives in the DB column; new writes
// always go through Storage.
func (r *ChatMessageRepository) ListByConversation(ctx context.Context, conversationID, userID string) ([]chat.Message, error) {
	const q = `
SELECT id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
FROM chat_messages
WHERE conversation_id = $1 AND user_id = $2
ORDER BY created_at ASC
`
	rows, err := r.db.QueryContext(ctx, q, conversationID, userID)
	if err != nil {
		return nil, fmt.Errorf("list messages: %w", err)
	}
	defer rows.Close()

	out := make([]chat.Message, 0)
	for rows.Next() {
		m, err := scanChatMessage(rows)
		if err != nil {
			return nil, fmt.Errorf("scan message: %w", err)
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate messages: %w", err)
	}
	return out, nil
}

// ListCompletedSince は user/assistant の completed メッセージを created_at 昇順で返す。
// 本文は content_storage_key 経由で呼び出し側が Storage から取得する。
func (r *ChatMessageRepository) ListCompletedSince(
	ctx context.Context,
	userID string,
	since time.Time,
	limit int,
) ([]chat.Message, error) {
	const q = `
SELECT id, user_id, conversation_id, role, status, attempt, content, content_storage_key, metadata, created_at, updated_at
FROM chat_messages
WHERE user_id = $1
  AND status = 'completed'
  AND role IN ('user', 'assistant')
  AND created_at > $2
ORDER BY created_at ASC
LIMIT $3
`
	rows, err := r.db.QueryContext(ctx, q, userID, since, limit)
	if err != nil {
		return nil, fmt.Errorf("list completed messages since cursor: %w", err)
	}
	defer rows.Close()

	out := make([]chat.Message, 0, limit)
	for rows.Next() {
		m, err := scanChatMessage(rows)
		if err != nil {
			return nil, fmt.Errorf("scan completed message: %w", err)
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate completed messages: %w", err)
	}
	return out, nil
}

// StorageKeysByConversation collects the non-NULL content_storage_key
// values for every message in a conversation. Used by the reaper to
// remove Storage objects before deleting the DB rows (CASCADE).
func (r *ChatMessageRepository) StorageKeysByConversation(ctx context.Context, conversationID string) ([]string, error) {
	const q = `
SELECT content_storage_key
FROM chat_messages
WHERE conversation_id = $1 AND content_storage_key IS NOT NULL
`
	rows, err := r.db.QueryContext(ctx, q, conversationID)
	if err != nil {
		return nil, fmt.Errorf("list storage keys: %w", err)
	}
	defer rows.Close()

	out := make([]string, 0)
	for rows.Next() {
		var key string
		if err := rows.Scan(&key); err != nil {
			return nil, fmt.Errorf("scan storage key: %w", err)
		}
		out = append(out, key)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate storage keys: %w", err)
	}
	return out, nil
}

func scanChatMessage(r rowScanner) (chat.Message, error) {
	var (
		m       chat.Message
		content sql.NullString
		key     sql.NullString
		metaRaw []byte
	)
	if err := r.Scan(
		&m.ID,
		&m.UserID,
		&m.ConversationID,
		&m.Role,
		&m.Status,
		&m.Attempt,
		&content,
		&key,
		&metaRaw,
		&m.CreatedAt,
		&m.UpdatedAt,
	); err != nil {
		return chat.Message{}, err
	}
	if content.Valid {
		s := content.String
		m.LegacyContent = &s
	}
	if key.Valid {
		s := key.String
		m.ContentStorageKey = &s
	}
	if len(metaRaw) > 0 {
		m.Metadata = json.RawMessage(metaRaw)
	} else {
		m.Metadata = json.RawMessage(`{}`)
	}
	return m, nil
}
