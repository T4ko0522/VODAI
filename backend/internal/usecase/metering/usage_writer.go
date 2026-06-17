// Package metering provides best-effort, asynchronous writers for usage_events
// and audit_logs. Both share the same contract: Record never blocks the
// caller's primary work, a full buffer drops the event with a WARN log, and a
// failed DB insert is logged but never surfaced. Start launches the drain
// goroutine; closing via Stop drains the remaining buffer before returning.
package metering

import (
	"context"

	"github.com/T4ko0522/VODAI/backend/internal/domain/metering"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

// defaultUsageBuffer bounds in-flight usage events. Sized so brief DB latency
// spikes are absorbed without dropping; sustained backpressure drops (the
// data is for billing/analytics, not correctness).
const defaultUsageBuffer = 1024

// UsageEventRepository is the persistence seam. *postgres.UsageEventRepository
// satisfies it.
type UsageEventRepository interface {
	Insert(ctx context.Context, ev metering.UsageEvent) error
}

// UsageWriter is a best-effort async writer for usage_events.
type UsageWriter struct {
	repo  UsageEventRepository
	queue chan metering.UsageEvent
	done  chan struct{}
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

// Start launches the drain goroutine. The provided ctx is used for inserts;
// Stop closes the queue and waits for the drain to finish, so call Start once
// at wiring time.
func (w *UsageWriter) Start(ctx context.Context) {
	go func() {
		defer close(w.done)
		for ev := range w.queue {
			if err := w.repo.Insert(ctx, ev); err != nil {
				logger.FromContext(ctx).Warn("usage_events insert failed",
					"error", err, "type", ev.Type)
			}
		}
	}()
}

// Record enqueues an event without blocking. A negative amount is dropped (the
// DB has a CHECK amount >= 0). A full buffer drops with a WARN so the caller's
// primary work is never stalled.
func (w *UsageWriter) Record(ctx context.Context, ev metering.UsageEvent) {
	if ev.Amount < 0 {
		logger.FromContext(ctx).Warn("usage_events dropped: negative amount",
			"type", ev.Type, "amount", ev.Amount)
		return
	}
	select {
	case w.queue <- ev:
	default:
		logger.FromContext(ctx).Warn("usage_events queue full, dropped",
			"type", ev.Type)
	}
}

// Stop closes the queue and blocks until the buffered events are drained. Safe
// to call once; further Record calls after Stop will panic (send on closed
// channel), matching standard lifecycle expectations.
func (w *UsageWriter) Stop() {
	close(w.queue)
	<-w.done
}
