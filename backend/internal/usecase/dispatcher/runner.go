package dispatcher

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

const (
	workerID          = "go-worker-dispatcher"
	staleLockTTL      = 2 * time.Minute
	reconcileInterval = 30 * time.Second
	dispatchInterval  = 2 * time.Second
	resultPopTimeout  = 5 * time.Second
	// heartbeatInterval must stay well below staleLockTTL so dispatched jobs
	// whose actual processing happens in the Python worker are kept alive
	// even when their analyze run takes minutes.
	heartbeatInterval = 30 * time.Second
)

// dispatchableTypes lists job types that should be dispatched to Redis.
// codegen and chat_understanding are dispatched here and consumed by
// in-process executor goroutines; analyze is consumed by the Python worker.
var dispatchableTypes = []job.Type{job.TypeAnalyze, job.TypeCodegen, job.TypeChatUnderstanding}

// Runner owns the four background goroutines that bridge Postgres render_jobs
// rows and the Redis job/result queues:
//
//   - stale lock reconciler — recovers jobs whose locked_by worker died
//   - lease heartbeat       — refreshes locked_at on in-flight dispatched jobs
//   - dispatcher            — claims queued rows and LPUSHes them onto Redis
//   - result consumer       — BRPOPs results and transitions render_jobs rows
//
// Run launches all four and blocks until ctx is cancelled.
type Runner struct {
	repo     *postgres.JobRepository
	queue    *infraredis.Queue
	inflight *inflightTracker
	log      *slog.Logger
}

// NewRunner constructs a dispatcher runner.
func NewRunner(repo *postgres.JobRepository, queue *infraredis.Queue, log *slog.Logger) *Runner {
	return &Runner{
		repo:     repo,
		queue:    queue,
		inflight: newInflightTracker(),
		log:      log,
	}
}

// Run launches the four dispatcher goroutines and blocks until they all
// observe ctx.Done() and exit.
func (r *Runner) Run(ctx context.Context) {
	var wg sync.WaitGroup
	wg.Add(4)
	go func() { defer wg.Done(); r.reconcileStaleLocks(ctx) }()
	go func() { defer wg.Done(); r.heartbeat(ctx) }()
	go func() { defer wg.Done(); r.dispatch(ctx) }()
	go func() { defer wg.Done(); r.consumeResults(ctx) }()
	wg.Wait()
}

func (r *Runner) reconcileStaleLocks(ctx context.Context) {
	ticker := time.NewTicker(reconcileInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			staleJobs, err := r.repo.FindStaleRunningJobs(ctx, staleLockTTL, 100)
			if err != nil {
				r.log.Error("stale lock scan failed", "error", err)
				continue
			}
			for _, stale := range staleJobs {
				recovered, err := r.repo.ResolveStaleJob(
					ctx, stale.ID, time.Now().UTC(),
					job.StaleLockErrorCode, "stale lock detected by reconciler",
				)
				if err != nil {
					r.log.Error("stale lock recovery failed", "error", err, "job_id", stale.ID)
					continue
				}
				r.inflight.Remove(recovered.ID)
				r.log.Info("stale lock recovered",
					"job_id", recovered.ID,
					"new_status", recovered.Status,
					"attempt", recovered.Attempt,
				)
			}
			if len(staleJobs) > 0 {
				r.log.Debug("reconciler tick", "stale_job_count", len(staleJobs))
			}
		}
	}
}

func (r *Runner) heartbeat(ctx context.Context) {
	ticker := time.NewTicker(heartbeatInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			ids := r.inflight.Snapshot()
			if len(ids) == 0 {
				continue
			}
			refreshed, err := r.repo.RefreshLocks(ctx, ids, workerID, time.Now().UTC())
			if err != nil {
				r.log.Error("heartbeat refresh failed", "error", err, "tracked", len(ids))
				continue
			}
			r.inflight.DropMissing(ids, refreshed)
			r.log.Debug("heartbeat tick", "tracked", len(ids), "refreshed", len(refreshed))
		}
	}
}

func (r *Runner) dispatch(ctx context.Context) {
	ticker := time.NewTicker(dispatchInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			for _, jType := range dispatchableTypes {
				dispatched := r.dispatchJobs(ctx, jType)
				if dispatched > 0 {
					r.log.Info("jobs dispatched", "type", jType, "count", dispatched)
				}
			}
		}
	}
}

func (r *Runner) consumeResults(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		default:
			for _, jType := range dispatchableTypes {
				r.consumeResult(ctx, string(jType))
			}
		}
	}
}

func (r *Runner) dispatchJobs(ctx context.Context, jType job.Type) int {
	dispatched := 0
	for {
		now := time.Now().UTC()
		claimed, err := r.repo.ClaimQueuedJob(ctx, jType, workerID, now)
		if err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				break
			}
			r.log.Error("claim job failed", "type", jType, "error", err)
			break
		}

		msg := infraredis.JobMessage{
			JobID:       claimed.ID,
			UserID:      claimed.UserID,
			ProjectID:   claimed.ProjectID,
			Type:        string(claimed.Type),
			Input:       claimed.Input,
			Attempt:     claimed.Attempt,
			MaxAttempts: claimed.MaxAttempts,
			CreatedAt:   claimed.CreatedAt,
		}
		if err := r.queue.Push(ctx, msg); err != nil {
			r.log.Error("redis push failed", "job_id", claimed.ID, "error", err)
			// Compensate: revert the claim so the job is not stranded in
			// running until the stale-lock reconciler eventually catches it.
			released, releaseErr := r.repo.ReleaseClaim(ctx, claimed.ID, workerID, time.Now().UTC())
			if releaseErr != nil {
				r.log.Error("release claim after push failure failed",
					"job_id", claimed.ID, "error", releaseErr)
			} else {
				r.log.Info("claim released after push failure",
					"job_id", released.ID,
					"new_status", released.Status,
					"attempt", released.Attempt,
				)
			}
			break
		}
		// Track this job so the heartbeat loop refreshes its lock until the
		// Python worker pushes a result back. If we crash before the result
		// arrives, the stale-lock reconciler still recovers the job after
		// the heartbeat stops.
		r.inflight.Add(claimed.ID)
		dispatched++
	}
	return dispatched
}

// consumeResult retains the chat-specific retry branch (jType ==
// TypeChatUnderstanding) inside the generic consumer for now. Untangling
// that seam is intentionally out of scope for the M1c extraction; revisit
// during the Phase 9 / observability work in M2.
func (r *Runner) consumeResult(ctx context.Context, jType string) {
	msg, err := r.queue.PopResult(ctx, jType, resultPopTimeout)
	if err != nil {
		if ctx.Err() != nil {
			return
		}
		r.log.Error("pop result failed", "type", jType, "error", err)
		return
	}
	if msg == nil {
		return
	}

	now := time.Now().UTC()
	switch msg.Status {
	case "done":
		if _, err := r.repo.CompleteJob(ctx, msg.JobID, msg.Attempt, now); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				// Stale-attempt result: drop the message but do NOT touch
				// inflight. A newer attempt may be tracked under the same
				// job_id, and removing it would orphan its heartbeat.
				// If no newer attempt exists, the next heartbeat tick will
				// observe locked_by mismatch and DropMissing will clean up.
				r.log.Warn("complete result discarded (no matching running attempt)",
					"job_id", msg.JobID, "attempt", msg.Attempt)
				return
			}
			HandleResultPersistFailure(ctx, r.queue, r.inflight, jType, msg, err, r.log)
			return
		}
		r.inflight.Remove(msg.JobID)
		r.log.Info("job completed", "job_id", msg.JobID, "attempt", msg.Attempt, "result_path", msg.ResultPath)
	case "failed":
		if jType == string(job.TypeChatUnderstanding) {
			retried, err := r.repo.RequeueRunningJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error)
			if err == nil {
				r.inflight.Remove(msg.JobID)
				r.log.Warn("chat job retry scheduled",
					"job_id", msg.JobID,
					"attempt", msg.Attempt,
					"next_run_at", retried.NextRunAt,
					"error_code", msg.ErrorCode,
					"error", msg.Error,
				)
				return
			}
			if !errors.Is(err, postgres.ErrNotFound) {
				HandleResultPersistFailure(ctx, r.queue, r.inflight, jType, msg, err, r.log)
				return
			}
		}
		if _, err := r.repo.FailJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				r.log.Warn("fail result discarded (no matching running attempt)",
					"job_id", msg.JobID, "attempt", msg.Attempt)
				return
			}
			HandleResultPersistFailure(ctx, r.queue, r.inflight, jType, msg, err, r.log)
			return
		}
		r.inflight.Remove(msg.JobID)
		r.log.Warn("job failed", "job_id", msg.JobID, "attempt", msg.Attempt, "error_code", msg.ErrorCode, "error", msg.Error)
	default:
		// Unknown status indicates a producer bug; we cannot replay safely.
		// Release the lease so the stale-lock reconciler can recover the
		// job — without this, heartbeat would refresh locked_at forever.
		r.log.Error("unknown result status; releasing lease for stale-lock recovery",
			"job_id", msg.JobID, "status", msg.Status)
		r.inflight.Remove(msg.JobID)
	}
}
