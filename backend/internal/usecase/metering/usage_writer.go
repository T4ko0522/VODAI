// Package metering provides best-effort, asynchronous writers for usage_events
// and audit_logs. Both share the same contract: Record never blocks the
// caller's primary work, a full buffer drops the event with a WARN log, and a
// failed DB insert is logged but never surfaced. Start launches the drain
// goroutine; closing via Stop drains the remaining buffer before returning.
package metering

import (
	"context"
	"sync"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/metering"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

// defaultUsageBuffer bounds in-flight usage events. Sized so brief DB latency
// spikes are absorbed without dropping; sustained backpressure drops (the
// data is for billing/analytics, not correctness).
const defaultUsageBuffer = 1024

// drainTimeout caps how long Stop waits for the residual buffer to be inserted
// on shutdown. It uses a fresh context detached from the producer lifecycle so
// the drain insert is not cancelled by the same cancel() that triggers Stop.
const drainTimeout = 10 * time.Second

// UsageEventRepository is the persistence seam. *postgres.UsageEventRepository
// satisfies it.
type UsageEventRepository interface {
	Insert(ctx context.Context, ev metering.UsageEvent) error
}

// UsageWriter is a best-effort async writer for usage_events.
//
// mu guards the Record/Stop race: Record holds RLock while it observes closed
// and sends, Stop takes the exclusive Lock to set closed and close the queue.
// This makes "send on closed channel" impossible without leaning on recover.
type UsageWriter struct {
	repo   UsageEventRepository
	queue  chan metering.UsageEvent
	done   chan struct{}
	mu     sync.RWMutex
	closed bool
}

// NewUsageWriter constructs a writer with the default buffer size.
func NewUsageWriter(repo UsageEventRepository) *UsageWriter {
	return NewUsageWriterSize(repo, defaultUsageBuffer)
}

// NewUsageWriterSize constructs a writer with an explicit buffer size (used by
// tests to force the full-buffer drop path deterministically).
func NewUsageWriterSize(repo UsageEventRepository, buffer int) *UsageWriter {
	if buffer < 1 {
		buffer = 1
	}
	return &UsageWriter{
		repo:  repo,
		queue: make(chan metering.UsageEvent, buffer),
		done:  make(chan struct{}),
	}
}

// Start launches the drain goroutine. ctx is the producer lifecycle context,
// used only as the logger source (so WARN logs carry request scope); inserts
// run on a fresh per-event context so a cancelled lifecycle ctx — which is what
// triggers Stop on shutdown — never aborts the residual drain. Call once at
// wiring time.
func (w *UsageWriter) Start(ctx context.Context) {
	go func() {
		defer close(w.done)
		log := logger.FromContext(ctx)
		for ev := range w.queue {
			insertCtx, cancel := context.WithTimeout(context.Background(), drainTimeout)
			if err := w.repo.Insert(insertCtx, ev); err != nil {
				log.Warn("usage_events insert failed", "error", err, "type", ev.Type)
			}
			cancel()
		}
	}()
}

// Record enqueues an event without blocking. A negative amount is dropped (the
// DB has a CHECK amount >= 0). A full buffer drops with a WARN so the caller's
// primary work is never stalled. After Stop, Record drops with a WARN rather
// than sending on the closed queue, so a late Record racing shutdown is safe.
func (w *UsageWriter) Record(ctx context.Context, ev metering.UsageEvent) {
	if ev.Amount < 0 {
		logger.FromContext(ctx).Warn("usage_events dropped: negative amount",
			"type", ev.Type, "amount", ev.Amount)
		return
	}
	w.mu.RLock()
	defer w.mu.RUnlock()
	if w.closed {
		logger.FromContext(ctx).Warn("usage_events dropped: writer stopped",
			"type", ev.Type)
		return
	}
	select {
	case w.queue <- ev:
	default:
		logger.FromContext(ctx).Warn("usage_events queue full, dropped",
			"type", ev.Type)
	}
}

// Stop marks the writer closed, closes the queue, and blocks until the buffered
// events are drained. Idempotent. Holding the exclusive lock while flipping
// closed and closing the queue ensures no Record (which holds RLock across its
// send) can send on the closed channel; the residual buffer is still drained.
func (w *UsageWriter) Stop() {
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
