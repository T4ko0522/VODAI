package dispatcher

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

// chatEventPublisher は codegen ライフサイクル (codegen_done / codegen_failed) を
// SSE チャネルに転送するための seam (M1b BLOCKER-N1)。
// テスト容易性のため interface として定義し、infraredis.ChatPubSub を満たす。
type chatEventPublisher interface {
	Publish(ctx context.Context, messageID string, event infraredis.ChatEvent) error
}

// jobInputGetter は codegen ジョブの input から AssistantMessageID を取り出すための
// seam。Runner では *postgres.JobRepository を渡すが、ユニットテストでは
// stub を渡せるよう interface 化した。
type jobInputGetter interface {
	GetJob(ctx context.Context, id string) (job.Job, error)
}

// publishCodegenLifecycle は publishCodegenLifecycleToChat のテスト用 entry。
// Runner メソッドから interface seam に切り出すことで、postgres.JobRepository
// 実体に依存せずに BLOCKER-N1 不変条件 (publish-after-complete) を検証できる。
func publishCodegenLifecycle(
	ctx context.Context,
	getter jobInputGetter,
	publisher chatEventPublisher,
	log *slog.Logger,
	msg *infraredis.ResultMessage,
	phase, errCode, errMsg string,
) {
	if publisher == nil {
		return
	}
	j, err := getter.GetJob(ctx, msg.JobID)
	if err != nil {
		log.Warn("publishCodegenLifecycle: GetJob failed; skipping SSE publish",
			"job_id", msg.JobID, "error", err)
		return
	}

	var input struct {
		AssistantMessageID string `json:"assistant_message_id"`
	}
	if err := json.Unmarshal(j.Input, &input); err != nil {
		log.Warn("publishCodegenLifecycle: unmarshal input failed; skipping SSE publish",
			"job_id", msg.JobID, "error", err)
		return
	}
	if input.AssistantMessageID == "" {
		return
	}

	var ev infraredis.ChatEvent
	if errCode != "" || errMsg != "" {
		meta, _ := json.Marshal(map[string]any{
			"phase":      phase,
			"error_code": errCode,
			"error":      errMsg,
		})
		ev = infraredis.ChatEvent{
			Type:      infraredis.ChatEventFailed,
			Status:    "failed",
			ErrorCode: errCode,
			Error:     errMsg,
			Metadata:  meta,
		}
	} else {
		meta, _ := json.Marshal(map[string]any{
			"phase":          phase,
			"codegen_job_id": msg.JobID,
		})
		ev = infraredis.ChatEvent{
			Type:     infraredis.ChatEventDone,
			Status:   "completed",
			Metadata: meta,
		}
	}

	if err := publisher.Publish(ctx, input.AssistantMessageID, ev); err != nil {
		log.Warn("publishCodegenLifecycle: publish failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
	}
}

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
	repo       *postgres.JobRepository
	queue      *infraredis.Queue
	inflight   *inflightTracker
	chatPubSub chatEventPublisher
	log        *slog.Logger
}

// NewRunner constructs a dispatcher runner.
//
// chatPubSub は codegen の DB 確定後に SSE へ codegen_done / codegen_failed を
// publish するための seam (M1b BLOCKER-N1)。nil を渡すと publish はスキップされる
// — テストや chat-less ワーカー構成での組み立てを許容するため。
func NewRunner(repo *postgres.JobRepository, queue *infraredis.Queue, chatPubSub chatEventPublisher, log *slog.Logger) *Runner {
	return &Runner{
		repo:       repo,
		queue:      queue,
		inflight:   newInflightTracker(),
		chatPubSub: chatPubSub,
		log:        log,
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

		// Bind job_id onto the context logger for all post-claim logs of this job.
		jobCtx := logger.With(ctx, "job_id", claimed.ID)
		jobLog := logger.FromContext(jobCtx)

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
		if err := r.queue.Push(jobCtx, msg); err != nil {
			jobLog.Error("redis push failed", "error", err)
			// Compensate: revert the claim so the job is not stranded in
			// running until the stale-lock reconciler eventually catches it.
			released, releaseErr := r.repo.ReleaseClaim(jobCtx, claimed.ID, workerID, time.Now().UTC())
			if releaseErr != nil {
				jobLog.Error("release claim after push failure failed",
					"error", releaseErr)
			} else {
				jobLog.Info("claim released after push failure",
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

	// Bind job_id onto the context logger so every result-handling log for
	// this job carries the correlation ID. duration_ms below measures the
	// DB-transition + lifecycle-publish span for the result.
	resultStart := time.Now()
	ctx = logger.With(ctx, "job_id", msg.JobID)
	log := logger.FromContext(ctx)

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
				log.Warn("complete result discarded (no matching running attempt)",
					"attempt", msg.Attempt)
				return
			}
			HandleResultPersistFailure(ctx, r.queue, r.inflight, jType, msg, err, log)
			return
		}
		r.inflight.Remove(msg.JobID)
		log.Info("job completed", "attempt", msg.Attempt, "result_path", msg.ResultPath,
			"duration_ms", time.Since(resultStart).Milliseconds())
		// M1b BLOCKER-N1: codegen 完了の SSE publish は CompleteJob が成功した「後」だけ。
		// done 受信 = DB 確定済みの invariant を確立し、fetchCodegenResult の 425 race を排除する。
		if jType == string(job.TypeCodegen) {
			r.publishCodegenLifecycleToChat(ctx, msg, "codegen_done", "", "")
		}
	case "failed":
		if jType == string(job.TypeChatUnderstanding) {
			retried, err := r.repo.RequeueRunningJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error)
			if err == nil {
				r.inflight.Remove(msg.JobID)
				log.Warn("chat job retry scheduled",
					"attempt", msg.Attempt,
					"next_run_at", retried.NextRunAt,
					"error_code", msg.ErrorCode,
					"error", msg.Error,
				)
				return
			}
			if !errors.Is(err, postgres.ErrNotFound) {
				HandleResultPersistFailure(ctx, r.queue, r.inflight, jType, msg, err, log)
				return
			}
		}
		if _, err := r.repo.FailJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				log.Warn("fail result discarded (no matching running attempt)",
					"attempt", msg.Attempt)
				return
			}
			HandleResultPersistFailure(ctx, r.queue, r.inflight, jType, msg, err, log)
			return
		}
		r.inflight.Remove(msg.JobID)
		log.Warn("job failed", "attempt", msg.Attempt, "error_code", msg.ErrorCode, "error", msg.Error,
			"duration_ms", time.Since(resultStart).Milliseconds())
		// M1b BLOCKER-N1: codegen 失敗の SSE publish も FailJob 成功後だけ。
		if jType == string(job.TypeCodegen) {
			r.publishCodegenLifecycleToChat(ctx, msg, "codegen_failed", msg.ErrorCode, msg.Error)
		}
	default:
		// Unknown status indicates a producer bug; we cannot replay safely.
		// Release the lease so the stale-lock reconciler can recover the
		// job — without this, heartbeat would refresh locked_at forever.
		log.Error("unknown result status; releasing lease for stale-lock recovery",
			"status", msg.Status)
		r.inflight.Remove(msg.JobID)
	}
}

// publishCodegenLifecycleToChat は publishCodegenLifecycle のメソッドラッパー。
// Runner の repo / chatPubSub / log を free 関数に橋渡しする。
func (r *Runner) publishCodegenLifecycleToChat(
	ctx context.Context,
	msg *infraredis.ResultMessage,
	phase, errCode, errMsg string,
) {
	if r.chatPubSub == nil {
		return
	}
	publishCodegenLifecycle(ctx, r.repo, r.chatPubSub, logger.FromContext(ctx), msg, phase, errCode, errMsg)
}
