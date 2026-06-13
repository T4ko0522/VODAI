package postgres

import (
	"context"
	"database/sql"
	"fmt"
	"time"
)

// DueUser is one user whose chat messages are ready for preference extraction.
type DueUser struct {
	UserID    string
	Since     time.Time
	Watermark time.Time
}

// ExtractionCursorRepository persists per-user preference extraction cursors.
type ExtractionCursorRepository struct {
	db *sql.DB
}

// NewExtractionCursorRepository creates an ExtractionCursorRepository.
func NewExtractionCursorRepository(db *sql.DB) *ExtractionCursorRepository {
	return &ExtractionCursorRepository{db: db}
}

// DueUsers は cursor より新しい completed user メッセージがあり、前回実行から
// minInterval 以上経過したユーザーを返す。
func (r *ExtractionCursorRepository) DueUsers(
	ctx context.Context,
	minInterval time.Duration,
	limit int,
) ([]DueUser, error) {
	const q = `
SELECT
    cm.user_id,
    COALESCE(c.last_message_created_at, 'epoch'::timestamptz) AS since,
    MAX(cm.created_at) AS watermark
FROM chat_messages cm
LEFT JOIN preference_extraction_cursors c ON c.user_id = cm.user_id
WHERE cm.role = 'user'
  AND cm.status = 'completed'
  AND cm.created_at > COALESCE(c.last_message_created_at, 'epoch'::timestamptz)
  AND (c.last_run_at IS NULL OR c.last_run_at < now() - make_interval(secs => $1))
GROUP BY cm.user_id, COALESCE(c.last_message_created_at, 'epoch'::timestamptz)
ORDER BY MAX(cm.created_at) ASC
LIMIT $2
`
	rows, err := r.db.QueryContext(ctx, q, int(minInterval.Seconds()), limit)
	if err != nil {
		return nil, fmt.Errorf("query due preference extraction users: %w", err)
	}
	defer rows.Close()

	out := make([]DueUser, 0, limit)
	for rows.Next() {
		var user DueUser
		if err := rows.Scan(&user.UserID, &user.Since, &user.Watermark); err != nil {
			return nil, fmt.Errorf("scan due preference extraction user: %w", err)
		}
		out = append(out, user)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate due preference extraction users: %w", err)
	}
	return out, nil
}

// Advance は指定ユーザーの抽出カーソルを watermark まで進める。
func (r *ExtractionCursorRepository) Advance(ctx context.Context, userID string, watermark time.Time) error {
	const q = `
INSERT INTO preference_extraction_cursors (user_id, last_message_created_at, last_run_at)
VALUES ($1, $2, now())
ON CONFLICT (user_id) DO UPDATE
   SET last_message_created_at = EXCLUDED.last_message_created_at,
       last_run_at = now(),
       updated_at = now()
`
	if _, err := r.db.ExecContext(ctx, q, userID, watermark); err != nil {
		return fmt.Errorf("advance preference extraction cursor: %w", err)
	}
	return nil
}
