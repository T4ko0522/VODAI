package postgres

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
)

// ConversationRepository persists chat conversations in Postgres.
//
// Ownership filtering is done at the application layer (user_id = ?) since
// the Go backend connects with service-role credentials that bypass RLS.
type ConversationRepository struct {
	db *sql.DB
}

func NewConversationRepository(db *sql.DB) *ConversationRepository {
	return &ConversationRepository{db: db}
}

// Create inserts a new conversation owned by userID under projectID.
// Title may be empty; the trigger keeps last_message_at = now() initially.
func (r *ConversationRepository) Create(ctx context.Context, userID, projectID, title string) (chat.Conversation, error) {
	const q = `
INSERT INTO conversations (user_id, project_id, title)
VALUES ($1, $2, $3)
RETURNING id, user_id, project_id, title, message_count, last_message_at, created_at, updated_at
`
	out, err := scanConversation(r.db.QueryRowContext(ctx, q, userID, projectID, title))
	if err != nil {
		return chat.Conversation{}, fmt.Errorf("create conversation: %w", err)
	}
	return out, nil
}

// Get fetches a conversation by id, scoped to userID for ownership.
// Returns ErrNotFound when no row matches.
func (r *ConversationRepository) Get(ctx context.Context, id, userID string) (chat.Conversation, error) {
	const q = `
SELECT id, user_id, project_id, title, message_count, last_message_at, created_at, updated_at
FROM conversations
WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
`
	out, err := scanConversation(r.db.QueryRowContext(ctx, q, id, userID))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return chat.Conversation{}, ErrNotFound
		}
		return chat.Conversation{}, fmt.Errorf("get conversation: %w", err)
	}
	return out, nil
}

// ListByProject returns conversations for (userID, projectID) ordered by
// most recent activity. Pagination is left to the API layer (LIMIT/OFFSET
// kwargs can be added if needed).
func (r *ConversationRepository) ListByProject(ctx context.Context, userID, projectID string, limit int) ([]chat.Conversation, error) {
	if limit <= 0 || limit > 200 {
		limit = 50
	}
	const q = `
SELECT id, user_id, project_id, title, message_count, last_message_at, created_at, updated_at
FROM conversations
WHERE user_id = $1 AND project_id = $2 AND deleted_at IS NULL
ORDER BY last_message_at DESC
LIMIT $3
`
	rows, err := r.db.QueryContext(ctx, q, userID, projectID, limit)
	if err != nil {
		return nil, fmt.Errorf("list conversations: %w", err)
	}
	defer rows.Close()

	out := make([]chat.Conversation, 0)
	for rows.Next() {
		c, err := scanConversation(rows)
		if err != nil {
			return nil, fmt.Errorf("scan conversation: %w", err)
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate conversations: %w", err)
	}
	return out, nil
}

// Delete tombstones the conversation. API reads exclude tombstoned rows, while
// chat_messages stay available for Storage purge retries before HardDelete.
func (r *ConversationRepository) Delete(ctx context.Context, id, userID string) error {
	const q = `
UPDATE conversations
   SET deleted_at = COALESCE(deleted_at, now()),
       updated_at = now()
 WHERE id = $1 AND user_id = $2
`
	res, err := r.db.ExecContext(ctx, q, id, userID)
	if err != nil {
		return fmt.Errorf("tombstone conversation: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("rows affected: %w", err)
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// HardDelete removes the tombstoned conversation row. Owing to the FK CASCADE
// on chat_messages, all child messages are deleted too.
func (r *ConversationRepository) HardDelete(ctx context.Context, id, userID string) error {
	const q = `DELETE FROM conversations WHERE id = $1 AND user_id = $2`
	res, err := r.db.ExecContext(ctx, q, id, userID)
	if err != nil {
		return fmt.Errorf("hard delete conversation: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("rows affected: %w", err)
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// ListExpired returns conversations whose last_message_at is older than the
// cutoff plus tombstoned conversations that still need Storage purge. Used by
// the worker reaper.
func (r *ConversationRepository) ListExpired(ctx context.Context, cutoff time.Time, limit int) ([]chat.Conversation, error) {
	if limit <= 0 || limit > 1000 {
		limit = 100
	}
	const q = `
SELECT id, user_id, project_id, title, message_count, last_message_at, created_at, updated_at
FROM conversations
WHERE deleted_at IS NOT NULL OR last_message_at < $1
ORDER BY COALESCE(deleted_at, last_message_at) ASC
LIMIT $2
`
	rows, err := r.db.QueryContext(ctx, q, cutoff, limit)
	if err != nil {
		return nil, fmt.Errorf("list expired conversations: %w", err)
	}
	defer rows.Close()

	out := make([]chat.Conversation, 0)
	for rows.Next() {
		c, err := scanConversation(rows)
		if err != nil {
			return nil, fmt.Errorf("scan conversation: %w", err)
		}
		out = append(out, c)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate expired conversations: %w", err)
	}
	return out, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanConversation(r rowScanner) (chat.Conversation, error) {
	var c chat.Conversation
	if err := r.Scan(
		&c.ID,
		&c.UserID,
		&c.ProjectID,
		&c.Title,
		&c.MessageCount,
		&c.LastMessageAt,
		&c.CreatedAt,
		&c.UpdatedAt,
	); err != nil {
		return chat.Conversation{}, err
	}
	return c, nil
}
