package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infrallm "github.com/T4ko0522/VODAI/backend/internal/infra/llm"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/codegen"
)

const (
	workerID           = "go-worker-dispatcher"
	staleLockTTL       = 2 * time.Minute
	staleLockErrorCode = "ERR_RESOURCE_STALE_LOCK"
	reconcileInterval  = 30 * time.Second
	dispatchInterval   = 2 * time.Second
	resultPopTimeout   = 5 * time.Second
	// heartbeatInterval must stay well below staleLockTTL so dispatched
	// jobs whose actual processing happens in the Python worker are kept
	// alive even when their analyze run takes minutes.
	heartbeatInterval = 30 * time.Second
)

// dispatchableTypes lists job types that should be dispatched to Redis.
// codegen is dispatched here and consumed by the in-process codegen
// executor goroutine; analyze is consumed by the Python worker.
var dispatchableTypes = []job.Type{job.TypeAnalyze, job.TypeCodegen}

// codegenJobPopTimeout bounds how long a single BRPOP blocks on the
// codegen job queue before the loop checks ctx.Done().
const codegenJobPopTimeout = 5 * time.Second

// codegenErrorCode is the error_code stored on render_jobs when the
// codegen LLM step fails. It is intentionally generic; the human-readable
// reason is stored in the error column.
const codegenErrorCode = "ERR_CODEGEN_LLM"

// inflightTracker holds the IDs of jobs that this Go worker has dispatched
// to Redis and is still waiting on a result for. It is consulted by the
// heartbeat loop to refresh locked_at on those rows.
type inflightTracker struct {
	mu  sync.Mutex
	ids map[string]struct{}
}

func newInflightTracker() *inflightTracker {
	return &inflightTracker{ids: make(map[string]struct{})}
}

func (t *inflightTracker) Add(id string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.ids[id] = struct{}{}
}

func (t *inflightTracker) Remove(id string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.ids, id)
}

func (t *inflightTracker) Snapshot() []string {
	t.mu.Lock()
	defer t.mu.Unlock()
	out := make([]string, 0, len(t.ids))
	for id := range t.ids {
		out = append(out, id)
	}
	return out
}

// DropMissing removes ids from the tracker that appear in `checked`
// but not in `present`. Ids added concurrently after `checked` was
// captured are preserved.
func (t *inflightTracker) DropMissing(checked, present []string) {
	keep := make(map[string]struct{}, len(present))
	for _, id := range present {
		keep[id] = struct{}{}
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	for _, id := range checked {
		if _, ok := keep[id]; ok {
			continue
		}
		delete(t.ids, id)
	}
}

func main() {
	cfg, err := config.Load()
	if err != nil {
		os.Exit(1)
	}

	log := logger.New(cfg.Env, cfg.LogLevel, "go-worker")
	log.Info("config loaded", cfg.LogSafe()...)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	db, err := postgres.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Error("failed to open database", "error", err)
		os.Exit(1)
	}
	defer db.Close()
	repo := postgres.NewJobRepository(db)

	rdb, err := infraredis.NewClient(ctx, cfg.Redis)
	if err != nil {
		log.Error("failed to connect redis", "error", err)
		os.Exit(1)
	}
	defer rdb.Close()
	queue := infraredis.NewQueue(rdb)
	codegenStore := infraredis.NewCodegenStore(rdb)

	// LLM client is required by the in-process codegen executor.
	llmClient, err := infrallm.NewOpenAIClient(cfg.LLM, log)
	if err != nil {
		log.Error("failed to create llm client", "error", err)
		os.Exit(1)
	}
	codegenSvc := codegen.NewService(llmClient, log)

	inflight := newInflightTracker()

	log.Info("worker started", "concurrency", cfg.Concurrency, "env", cfg.Env)

	// Goroutine: stale lock reconciler
	go func() {
		ticker := time.NewTicker(reconcileInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				staleJobs, err := repo.FindStaleRunningJobs(ctx, staleLockTTL, 100)
				if err != nil {
					log.Error("stale lock scan failed", "error", err)
					continue
				}
				for _, stale := range staleJobs {
					recovered, err := repo.ResolveStaleJob(
						ctx, stale.ID, time.Now().UTC(),
						staleLockErrorCode, "stale lock detected by reconciler",
					)
					if err != nil {
						log.Error("stale lock recovery failed", "error", err, "job_id", stale.ID)
						continue
					}
					inflight.Remove(recovered.ID)
					log.Info("stale lock recovered",
						"job_id", recovered.ID,
						"new_status", recovered.Status,
						"attempt", recovered.Attempt,
					)
				}
				if len(staleJobs) > 0 {
					log.Debug("reconciler tick", "stale_job_count", len(staleJobs))
				}
			}
		}
	}()

	// Goroutine: lease heartbeat (refresh locked_at for in-flight dispatched jobs)
	go func() {
		ticker := time.NewTicker(heartbeatInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				ids := inflight.Snapshot()
				if len(ids) == 0 {
					continue
				}
				refreshed, err := repo.RefreshLocks(ctx, ids, workerID, time.Now().UTC())
				if err != nil {
					log.Error("heartbeat refresh failed", "error", err, "tracked", len(ids))
					continue
				}
				inflight.DropMissing(ids, refreshed)
				log.Debug("heartbeat tick", "tracked", len(ids), "refreshed", len(refreshed))
			}
		}
	}()

	// Goroutine: job dispatcher (DB queued → Redis LPUSH)
	go func() {
		ticker := time.NewTicker(dispatchInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				for _, jType := range dispatchableTypes {
					dispatched := dispatchJobs(ctx, repo, queue, inflight, jType, log)
					if dispatched > 0 {
						log.Info("jobs dispatched", "type", jType, "count", dispatched)
					}
				}
			}
		}
	}()

	// Goroutine: result consumer (Redis BRPOP → DB status update)
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			default:
				for _, jType := range dispatchableTypes {
					consumeResult(ctx, repo, queue, inflight, string(jType), log)
				}
			}
		}
	}()

	// Goroutine: codegen executor (Redis BRPOP jobs:codegen → LLM →
	// CodegenStore + Redis results:codegen). The result consumer above
	// then translates the result message into a DB status transition.
	go runCodegenExecutor(ctx, queue, codegenStore, codegenSvc, log)

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	cancel()
	log.Info("worker stopped")
}

func dispatchJobs(
	ctx context.Context,
	repo *postgres.JobRepository,
	queue *infraredis.Queue,
	inflight *inflightTracker,
	jType job.Type,
	log interface {
		Info(string, ...any)
		Error(string, ...any)
	},
) int {
	dispatched := 0
	for {
		now := time.Now().UTC()
		claimed, err := repo.ClaimQueuedJob(ctx, jType, workerID, now)
		if err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				break
			}
			log.Error("claim job failed", "type", jType, "error", err)
			break
		}

		msg := infraredis.JobMessage{
			JobID:     claimed.ID,
			UserID:    claimed.UserID,
			ProjectID: claimed.ProjectID,
			Type:      string(claimed.Type),
			Input:     claimed.Input,
			Attempt:   claimed.Attempt,
			CreatedAt: claimed.CreatedAt,
		}
		if err := queue.Push(ctx, msg); err != nil {
			log.Error("redis push failed", "job_id", claimed.ID, "error", err)
			// Compensate: revert the claim so the job is not stranded in
			// running until the stale-lock reconciler eventually catches it.
			released, releaseErr := repo.ReleaseClaim(ctx, claimed.ID, workerID, time.Now().UTC())
			if releaseErr != nil {
				log.Error("release claim after push failure failed",
					"job_id", claimed.ID, "error", releaseErr)
			} else {
				log.Info("claim released after push failure",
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
		inflight.Add(claimed.ID)
		dispatched++
	}
	return dispatched
}

func consumeResult(
	ctx context.Context,
	repo *postgres.JobRepository,
	queue *infraredis.Queue,
	inflight *inflightTracker,
	jType string,
	log interface {
		Info(string, ...any)
		Error(string, ...any)
		Warn(string, ...any)
	},
) {
	msg, err := queue.PopResult(ctx, jType, resultPopTimeout)
	if err != nil {
		if ctx.Err() != nil {
			return
		}
		log.Error("pop result failed", "type", jType, "error", err)
		return
	}
	if msg == nil {
		return
	}

	now := time.Now().UTC()
	switch msg.Status {
	case "done":
		if _, err := repo.CompleteJob(ctx, msg.JobID, msg.Attempt, now); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				// Stale-attempt result: drop the message but do NOT touch
				// inflight. A newer attempt may be tracked under the same
				// job_id, and removing it would orphan its heartbeat.
				// If no newer attempt exists, the next heartbeat tick will
				// observe locked_by mismatch and DropMissing will clean up.
				log.Warn("complete result discarded (no matching running attempt)",
					"job_id", msg.JobID, "attempt", msg.Attempt)
				return
			}
			handleResultPersistFailure(ctx, queue, inflight, jType, msg, err, log)
			return
		}
		inflight.Remove(msg.JobID)
		log.Info("job completed", "job_id", msg.JobID, "attempt", msg.Attempt, "result_path", msg.ResultPath)
	case "failed":
		if _, err := repo.FailJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				log.Warn("fail result discarded (no matching running attempt)",
					"job_id", msg.JobID, "attempt", msg.Attempt)
				return
			}
			handleResultPersistFailure(ctx, queue, inflight, jType, msg, err, log)
			return
		}
		inflight.Remove(msg.JobID)
		log.Warn("job failed", "job_id", msg.JobID, "attempt", msg.Attempt, "error_code", msg.ErrorCode, "error", msg.Error)
	default:
		// Unknown status indicates a producer bug; we cannot replay safely.
		// Release the lease so the stale-lock reconciler can recover the
		// job — without this, heartbeat would refresh locked_at forever.
		log.Error("unknown result status; releasing lease for stale-lock recovery",
			"job_id", msg.JobID, "status", msg.Status)
		inflight.Remove(msg.JobID)
	}
}

// runCodegenExecutor pulls jobs from vodai:jobs:codegen, runs the code
// generation LLM, and pushes a ResultMessage to vodai:results:codegen so
// the existing result consumer transitions the DB row to done/failed.
//
// On success, the validated JobOutput is also written to CodegenStore so
// the API process can serve it via GET /jobs/{jobId}/codegen.
//
// This function does not touch render_jobs directly: all DB writes flow
// through the result consumer to keep the codegen path on the same
// attempt-tracking and stale-lock recovery semantics as analyze jobs.
func runCodegenExecutor(
	ctx context.Context,
	queue *infraredis.Queue,
	store *infraredis.CodegenStore,
	svc *codegen.Service,
	log interface {
		Info(string, ...any)
		Error(string, ...any)
		Warn(string, ...any)
	},
) {
	const jType = string(job.TypeCodegen)
	for {
		if ctx.Err() != nil {
			return
		}
		msg, err := queue.PopJob(ctx, jType, codegenJobPopTimeout)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Error("pop codegen job failed", "error", err)
			continue
		}
		if msg == nil {
			continue
		}
		executeCodegenJob(ctx, queue, store, svc, msg, log)
	}
}

func executeCodegenJob(
	ctx context.Context,
	queue *infraredis.Queue,
	store *infraredis.CodegenStore,
	svc *codegen.Service,
	msg *infraredis.JobMessage,
	log interface {
		Info(string, ...any)
		Error(string, ...any)
		Warn(string, ...any)
	},
) {
	var input codegen.JobInput
	if err := json.Unmarshal(msg.Input, &input); err != nil {
		log.Error("decode codegen input failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		pushCodegenFailure(ctx, queue, msg, "ERR_CODEGEN_INPUT", err.Error(), log)
		return
	}

	out, err := svc.Run(ctx, input)
	if err != nil {
		log.Warn("codegen execution failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		pushCodegenFailure(ctx, queue, msg, codegenErrorCode, err.Error(), log)
		return
	}

	if err := store.SaveJSON(ctx, msg.JobID, out); err != nil {
		// Persisting the result is required for the frontend to consume
		// it. Treat a save failure as a job failure so the user sees a
		// clear retryable state instead of a "done" job with no payload.
		log.Error("save codegen result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		pushCodegenFailure(ctx, queue, msg, "ERR_CODEGEN_PERSIST", err.Error(), log)
		return
	}

	if err := queue.PushResult(ctx, string(job.TypeCodegen), infraredis.ResultMessage{
		JobID:   msg.JobID,
		Attempt: msg.Attempt,
		Status:  "done",
	}); err != nil {
		log.Error("push codegen done result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}
}

func pushCodegenFailure(
	ctx context.Context,
	queue *infraredis.Queue,
	msg *infraredis.JobMessage,
	errCode, errMsg string,
	log interface {
		Error(string, ...any)
	},
) {
	if err := queue.PushResult(ctx, string(job.TypeCodegen), infraredis.ResultMessage{
		JobID:     msg.JobID,
		Attempt:   msg.Attempt,
		Status:    "failed",
		Error:     errMsg,
		ErrorCode: errCode,
	}); err != nil {
		log.Error("push codegen failed result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}
}

// handleResultPersistFailure is invoked when CompleteJob/FailJob returns a
// non-ErrNotFound error (typically a transient DB failure). Without this,
// the result message has already been popped from Redis and the job stays
// in running forever because the heartbeat keeps refreshing locked_at.
//
// Strategy: re-enqueue the result so a later consumer tick can retry the
// DB update. If even the re-enqueue fails, fall back to releasing the
// lease so stale-lock recovery can resolve the job (data on disk is lost
// for that attempt but the job no longer hangs).
func handleResultPersistFailure(
	ctx context.Context,
	queue *infraredis.Queue,
	inflight *inflightTracker,
	jType string,
	msg *infraredis.ResultMessage,
	cause error,
	log interface {
		Info(string, ...any)
		Error(string, ...any)
		Warn(string, ...any)
	},
) {
	log.Error("persist result failed; requeuing for retry",
		"job_id", msg.JobID, "attempt", msg.Attempt, "status", msg.Status, "error", cause)
	if pushErr := queue.PushResult(ctx, jType, *msg); pushErr != nil {
		log.Error("requeue result failed; releasing lease for stale-lock recovery",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", pushErr)
		inflight.Remove(msg.JobID)
	}
}
