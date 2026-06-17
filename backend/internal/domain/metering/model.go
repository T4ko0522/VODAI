// Package metering defines the usage_events domain model written at LLM /
// render / ASR instrumentation points. Persistence lives in
// internal/infra/db/postgres and the best-effort async writer in
// internal/usecase/metering.
package metering

import (
	"encoding/json"
	"time"
)

// UsageType enumerates billable usage categories. It mirrors the Postgres
// usage_type enum. ASR is recorded as TypeLLMTokens with meta.subtype="asr"
// (20-observability §4.2.3 recommended option A) so no new enum value is
// needed.
type UsageType string

const (
	// TypeLLMTokens counts LLM token consumption (amount = total tokens).
	TypeLLMTokens UsageType = "llm_tokens"
	// TypeRenderSeconds counts render wall-clock seconds (amount = seconds).
	TypeRenderSeconds UsageType = "render_seconds"
	// TypeStorageBytes counts stored bytes.
	TypeStorageBytes UsageType = "storage_bytes"
	// TypeEgressBytes counts egress bytes.
	TypeEgressBytes UsageType = "egress_bytes"
)

// Platform enumerates the originating layer. Mirrors the Postgres platform
// enum ('web' / 'api' / 'worker').
type Platform string

const (
	// PlatformWeb is the Next.js frontend.
	PlatformWeb Platform = "web"
	// PlatformAPI is the Go HTTP API (handler-initiated).
	PlatformAPI Platform = "api"
	// PlatformWorker is a Go worker process (job-initiated).
	PlatformWorker Platform = "worker"
)

// UsageEvent is a single usage_events row. amount must be >= 0 (enforced by a
// DB CHECK constraint); the writer drops negative amounts defensively.
type UsageEvent struct {
	UserID    string
	ProjectID string // optional; empty → NULL
	Type      UsageType
	Amount    int64
	Meta      json.RawMessage
	Platform  Platform
	CreatedAt time.Time
}
