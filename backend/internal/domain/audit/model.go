// Package audit defines the audit_logs domain model written for Go-side
// mutations (job cancel/retry, conversation create/delete, storage manifest
// upsert). It is intentionally free of infrastructure concerns: persistence
// lives in internal/infra/db/postgres and the best-effort async writer in
// internal/usecase/metering.
package audit

import (
	"encoding/json"
	"time"
)

// Actor enumerates who performed an audited action. It mirrors the Postgres
// actor_type enum ('user' / 'system' / 'worker').
type Actor string

const (
	// ActorUser is an end-user-initiated mutation.
	ActorUser Actor = "user"
	// ActorSystem is a backend-initiated mutation with no end user.
	ActorSystem Actor = "system"
	// ActorWorker is a worker-process-initiated mutation.
	ActorWorker Actor = "worker"
)

// Log is a single audit_logs row.
//
// Sensitivity: diff must never contain passwords, tokens, or raw secrets.
// Callers build diff from non-sensitive identifiers and state snapshots only.
type Log struct {
	UserID      string
	Actor       Actor
	Action      string
	EntityTable string
	EntityID    string
	Diff        json.RawMessage
	RequestID   string // correlation id (T-14); may be empty
	UserAgent   string // may be empty
	IPAddress   string // may be empty
	CreatedAt   time.Time
}
