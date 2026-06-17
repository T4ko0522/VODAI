package metering

import (
	"context"
	"sync"

	"github.com/T4ko0522/VODAI/backend/internal/domain/audit"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

// defaultAuditBuffer bounds in-flight audit logs. Audit volume tracks
// mutations (cancel/retry/conversation/storage), which are far lower than
// usage events, so a smaller buffer suffices.
const defaultAuditBuffer = 512

// AuditLogRepository is the persistence seam. *postgres.AuditLogRepository
// satisfies it.
type AuditLogRepository interface {
	Insert(ctx context.Context, log audit.Log) error
}

// AuditWriter is a best-effort async writer for audit_logs, mirroring
// UsageWriter's drop-on-full / log-on-failure contract. mu guards the
// Record/Stop race identically to UsageWriter.
type AuditWriter struct {
	repo   AuditLogRepository
	queue  chan audit.Log
	done   chan struct{}
	mu     sync.RWMutex
	closed bool
}

// NewAuditWriter constructs a writer with the default buffer size.
func NewAuditWriter(repo AuditLogRepository) *AuditWriter {
	return NewAuditWriterSize(repo, defaultAuditBuffer)
}

// NewAuditWriterSize constructs a writer with an explicit buffer size (used by
// tests to force the full-buffer drop path deterministically).
func NewAuditWriterSize(repo AuditLogRepository, buffer int) *AuditWriter {
	if buffer < 1 {
		buffer = 1
	}
	return &AuditWriter{
		repo:  repo,
		queue: make(chan audit.Log, buffer),
		done:  make(chan struct{}),
	}
}

// Start launches the drain goroutine. See UsageWriter.Start for lifecycle:
// ctx is the logger source only; inserts run on a fresh per-event context so
// a cancelled lifecycle ctx never aborts the residual shutdown drain.
func (w *AuditWriter) Start(ctx context.Context) {
	go func() {
		defer close(w.done)
		log := logger.FromContext(ctx)
		for entry := range w.queue {
			insertCtx, cancel := context.WithTimeout(context.Background(), drainTimeout)
			if err := w.repo.Insert(insertCtx, entry); err != nil {
				log.Warn("audit_logs insert failed",
					"error", err, "action", entry.Action, "entity_table", entry.EntityTable)
			}
			cancel()
		}
	}()
}

// Record enqueues an audit log without blocking. The request_id is taken from
// the context logger chain only when the caller left it empty (see
// requestIDFromContext). A full buffer drops with a WARN.
func (w *AuditWriter) Record(ctx context.Context, entry audit.Log) {
	if entry.RequestID == "" {
		entry.RequestID = requestIDFromContext(ctx)
	}
	w.mu.RLock()
	defer w.mu.RUnlock()
	if w.closed {
		logger.FromContext(ctx).Warn("audit_logs dropped: writer stopped",
			"action", entry.Action, "entity_table", entry.EntityTable)
		return
	}
	select {
	case w.queue <- entry:
	default:
		logger.FromContext(ctx).Warn("audit_logs queue full, dropped",
			"action", entry.Action, "entity_table", entry.EntityTable)
	}
}

// Stop marks the writer closed, closes the queue, and blocks until buffered
// entries are drained. Idempotent; see UsageWriter.Stop for the locking
// rationale that makes a concurrent Record safe.
func (w *AuditWriter) Stop() {
	w.mu.Lock()
	if w.closed {
		w.mu.Unlock()
		<-w.done
		return
	}
	w.closed = true
	close(w.queue)
	w.mu.Unlock()
	<-w.done
}
