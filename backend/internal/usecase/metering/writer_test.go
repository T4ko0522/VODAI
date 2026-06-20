package metering_test

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/domain/audit"
	domainmetering "github.com/T4ko0522/VODAI/backend/internal/domain/metering"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/metering"
)

// blockingUsageRepo blocks each Insert on a release channel so a test can hold
// the drain goroutine busy and deterministically fill the buffer.
type blockingUsageRepo struct {
	release chan struct{}
	mu      sync.Mutex
	got     []domainmetering.UsageEvent
}

func (r *blockingUsageRepo) Insert(_ context.Context, ev domainmetering.UsageEvent) error {
	<-r.release
	r.mu.Lock()
	r.got = append(r.got, ev)
	r.mu.Unlock()
	return nil
}

func TestUsageWriter_FlushesAsync(t *testing.T) {
	repo := &recordingUsageRepo{done: make(chan domainmetering.UsageEvent, 4)}
	w := metering.NewUsageWriter(repo)
	w.Start(context.Background())

	w.Record(context.Background(), domainmetering.UsageEvent{
		UserID: "u1", Type: domainmetering.TypeLLMTokens, Amount: 42,
	})

	got := <-repo.done // synchronizes on the async insert, no sleep
	if got.Amount != 42 || got.UserID != "u1" {
		t.Fatalf("unexpected event: %+v", got)
	}
	w.Stop()
}

func TestUsageWriter_DropsWhenFull(t *testing.T) {
	repo := &blockingUsageRepo{release: make(chan struct{})}
	// buffer=1: one event occupies the drain goroutine (blocked on Insert),
	// one event fills the buffer, the rest must drop.
	w := metering.NewUsageWriterSize(repo, 1)
	w.Start(context.Background())

	var dropBuf logBuffer
	ctx := logger.WithLogger(context.Background(), dropBuf.logger())

	// First Record is picked up by the drain goroutine and blocks in Insert.
	w.Record(ctx, domainmetering.UsageEvent{UserID: "u", Type: domainmetering.TypeLLMTokens, Amount: 1})
	// Fill the single buffer slot, then overflow several times.
	for range 20 {
		w.Record(ctx, domainmetering.UsageEvent{UserID: "u", Type: domainmetering.TypeLLMTokens, Amount: 1})
	}

	if !dropBuf.contains("queue full") {
		t.Errorf("expected a queue-full WARN log, got: %s", dropBuf.String())
	}

	// Unblock the drain so Stop can finish.
	close(repo.release)
	w.Stop()
}

func TestUsageWriter_DropsNegativeAmount(t *testing.T) {
	repo := &recordingUsageRepo{done: make(chan domainmetering.UsageEvent, 1)}
	w := metering.NewUsageWriter(repo)
	w.Start(context.Background())

	var buf logBuffer
	ctx := logger.WithLogger(context.Background(), buf.logger())
	w.Record(ctx, domainmetering.UsageEvent{UserID: "u", Type: domainmetering.TypeLLMTokens, Amount: -5})

	if !buf.contains("negative amount") {
		t.Errorf("expected negative-amount WARN, got: %s", buf.String())
	}
	w.Stop()
}

func TestUsageWriter_InsertFailureDoesNotPanic(t *testing.T) {
	repo := &failingUsageRepo{done: make(chan struct{}, 1)}
	w := metering.NewUsageWriter(repo)
	var buf logBuffer
	ctx := logger.WithLogger(context.Background(), buf.logger())
	w.Start(ctx)
	w.Record(ctx, domainmetering.UsageEvent{UserID: "u", Type: domainmetering.TypeLLMTokens, Amount: 1})
	<-repo.done
	w.Stop()
	if !buf.contains("insert failed") {
		t.Errorf("expected insert-failed WARN, got: %s", buf.String())
	}
}

func TestAuditWriter_PopulatesRequestIDFromContext(t *testing.T) {
	repo := &recordingAuditRepo{done: make(chan audit.Log, 1)}
	w := metering.NewAuditWriter(repo)
	w.Start(context.Background())

	const reqID = "req-123"
	ctx := logger.WithRequestID(context.Background(), reqID)
	w.Record(ctx, audit.Log{UserID: "u", Actor: audit.ActorUser, Action: "job.cancel", EntityTable: "render_jobs", EntityID: "j1"})

	got := <-repo.done
	if got.RequestID != reqID {
		t.Errorf("RequestID = %q, want %q", got.RequestID, reqID)
	}
	w.Stop()
}

func TestAuditWriter_KeepsExplicitRequestID(t *testing.T) {
	repo := &recordingAuditRepo{done: make(chan audit.Log, 1)}
	w := metering.NewAuditWriter(repo)
	w.Start(context.Background())

	ctx := logger.WithRequestID(context.Background(), "ctx-id")
	w.Record(ctx, audit.Log{UserID: "u", Action: "x", EntityTable: "t", EntityID: "e", RequestID: "explicit"})

	got := <-repo.done
	if got.RequestID != "explicit" {
		t.Errorf("RequestID = %q, want explicit", got.RequestID)
	}
	w.Stop()
}

// ctxCapturingUsageRepo records whether the ctx passed to Insert was already
// cancelled, so the test can prove the drain insert uses a fresh context
// detached from the (cancelled) producer lifecycle ctx.
type ctxCapturingUsageRepo struct {
	done       chan struct{}
	ctxErrSeen error
}

func (r *ctxCapturingUsageRepo) Insert(ctx context.Context, _ domainmetering.UsageEvent) error {
	r.ctxErrSeen = ctx.Err()
	r.done <- struct{}{}
	return nil
}

func TestUsageWriter_DrainsAfterLifecycleCtxCancelled(t *testing.T) {
	repo := &ctxCapturingUsageRepo{done: make(chan struct{}, 1)}
	w := metering.NewUsageWriter(repo)

	// Start with a cancellable lifecycle ctx, enqueue, then cancel before Stop —
	// mirroring a worker shutdown where cancel() precedes Stop().
	ctx, cancel := context.WithCancel(context.Background())
	w.Start(ctx)
	w.Record(context.Background(), domainmetering.UsageEvent{
		UserID: "u", Type: domainmetering.TypeLLMTokens, Amount: 7,
	})
	cancel()
	w.Stop()

	if repo.ctxErrSeen != nil {
		t.Errorf("drain insert ran with cancelled ctx (err=%v); want fresh ctx", repo.ctxErrSeen)
	}
}

func TestUsageWriter_RecordAfterStopDrops(t *testing.T) {
	repo := &recordingUsageRepo{done: make(chan domainmetering.UsageEvent, 1)}
	w := metering.NewUsageWriter(repo)
	w.Start(context.Background())
	w.Stop()

	var buf logBuffer
	ctx := logger.WithLogger(context.Background(), buf.logger())
	// Must not panic (send on closed channel) and must drop with a WARN.
	w.Record(ctx, domainmetering.UsageEvent{UserID: "u", Type: domainmetering.TypeLLMTokens, Amount: 1})
	if !buf.contains("writer stopped") {
		t.Errorf("expected writer-stopped WARN, got: %s", buf.String())
	}
}

// noopUsageRepo accepts events without blocking, for race-detector stress.
type noopUsageRepo struct{}

func (noopUsageRepo) Insert(context.Context, domainmetering.UsageEvent) error { return nil }

func TestUsageWriter_ConcurrentRecordAndStopNoPanic(t *testing.T) {
	// Run under `go test -race` to catch the Record/Stop data race + the
	// send-on-closed-channel panic.
	w := metering.NewUsageWriterSize(noopUsageRepo{}, 8)
	w.Start(context.Background())

	var wg sync.WaitGroup
	for range 16 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 50 {
				w.Record(context.Background(), domainmetering.UsageEvent{
					UserID: "u", Type: domainmetering.TypeLLMTokens, Amount: 1,
				})
			}
		}()
	}

	// Stop concurrently with in-flight Records.
	go w.Stop()
	wg.Wait()
	w.Stop() // idempotent second call must not panic.
}

// --- helpers ---

type recordingUsageRepo struct {
	done chan domainmetering.UsageEvent
}

func (r *recordingUsageRepo) Insert(_ context.Context, ev domainmetering.UsageEvent) error {
	r.done <- ev
	return nil
}

type failingUsageRepo struct {
	done chan struct{}
}

func (r *failingUsageRepo) Insert(_ context.Context, _ domainmetering.UsageEvent) error {
	defer func() { r.done <- struct{}{} }()
	return errors.New("boom")
}

type recordingAuditRepo struct {
	done chan audit.Log
}

func (r *recordingAuditRepo) Insert(_ context.Context, l audit.Log) error {
	r.done <- l
	return nil
}
