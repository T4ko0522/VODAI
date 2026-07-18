package postgres

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/T4ko0522/VODAI/backend/internal/domain/audit"
)

// AuditLogRepository persists audit_logs rows. Writes come from the
// best-effort async AuditWriter, never directly from request handlers.
type AuditLogRepository struct {
	db *sql.DB
}

// NewAuditLogRepository constructs the repository.
func NewAuditLogRepository(db *sql.DB) *AuditLogRepository {
	return &AuditLogRepository{db: db}
}

// Insert writes one audit log. Empty optional string fields (request_id,
// user_agent, ip_address) are stored as NULL; empty diff defaults to '{}'.
func (r *AuditLogRepository) Insert(ctx context.Context, log audit.Log) error {
	const q = `
INSERT INTO audit_logs (user_id, actor, action, entity_table, entity_id, diff, ip_address, user_agent, request_id, created_at)
VALUES ($1, $2, $3, $4, $5, COALESCE($6, '{}'::jsonb), $7, $8, $9, COALESCE($10, now()))
`
	if _, err := r.db.ExecContext(ctx, q,
		log.UserID,
		string(log.Actor),
		log.Action,
		log.EntityTable,
		log.EntityID,
		rawOrNil(log.Diff),
		nullIfEmpty(log.IPAddress),
		nullIfEmpty(log.UserAgent),
		nullIfEmpty(log.RequestID),
		nullIfZeroTime(log),
	); err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return nil
}

// rawOrNil returns the diff as string because pgx sends []byte with the
// bytea OID, which breaks the `COALESCE($6, '{}'::jsonb)` cast (SQLSTATE 22P02).
func rawOrNil(b []byte) any {
	if len(b) == 0 {
		return nil
	}
	return string(b)
}

func nullIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func nullIfZeroTime(log audit.Log) any {
	if log.CreatedAt.IsZero() {
		return nil
	}
	return log.CreatedAt
}
