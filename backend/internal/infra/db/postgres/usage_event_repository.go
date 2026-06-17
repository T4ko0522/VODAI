package postgres

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/T4ko0522/VODAI/backend/internal/domain/metering"
)

// UsageEventRepository persists usage_events rows. Writes come from the
// best-effort async UsageWriter, never directly from request handlers.
type UsageEventRepository struct {
	db *sql.DB
}

// NewUsageEventRepository constructs the repository.
func NewUsageEventRepository(db *sql.DB) *UsageEventRepository {
	return &UsageEventRepository{db: db}
}

// Insert writes one usage event. An empty ProjectID is stored as NULL; an
// empty Meta defaults to '{}'. created_at is left to the DB default when
// CreatedAt is zero.
func (r *UsageEventRepository) Insert(ctx context.Context, ev metering.UsageEvent) error {
	const q = `
INSERT INTO usage_events (user_id, project_id, type, amount, meta, platform, created_at)
VALUES ($1, $2, $3, $4, COALESCE($5, '{}'::jsonb), $6, COALESCE($7, now()))
`
	var projectID any
	if ev.ProjectID != "" {
		projectID = ev.ProjectID
	}
	var meta any
	if len(ev.Meta) > 0 {
		meta = []byte(ev.Meta)
	}
	var createdAt any
	if !ev.CreatedAt.IsZero() {
		createdAt = ev.CreatedAt
	}
	if _, err := r.db.ExecContext(ctx, q,
		ev.UserID, projectID, string(ev.Type), ev.Amount, meta, string(ev.Platform), createdAt,
	); err != nil {
		return fmt.Errorf("insert usage event: %w", err)
	}
	return nil
}
