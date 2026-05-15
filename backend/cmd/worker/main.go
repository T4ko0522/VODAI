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
	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infrallm "github.com/T4ko0522/VODAI/backend/internal/infra/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	usecasechat "github.com/T4ko0522/VODAI/backend/internal/usecase/chat"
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
// codegen and chat_understanding are dispatched here and consumed by
// in-process executor goroutines; analyze is consumed by the Python worker.
var dispatchableTypes = []job.Type{job.TypeAnalyze, job.TypeCodegen, job.TypeChatUnderstanding}

// codegenJobPopTimeout bounds how long a single BRPOP blocks on the
// codegen job queue before the loop checks ctx.Done().
const codegenJobPopTimeout = 5 * time.Second

// chatJobPopTimeout mirrors codegenJobPopTimeout for the chat_understanding
// queue. Kept separate so individual queues can be tuned independently.
const chatJobPopTimeout = 5 * time.Second

// codegenJobMaxAttemptsFromChat caps automatic retries for codegen jobs
// that the chat_understanding executor enqueues. Mirrors the constant in
// the API ChatHandler so the two enqueue paths agree.
const codegenJobMaxAttemptsFromChat = 3

// chatJobMaxAttemptsFallback is consulted only when JobMessage.MaxAttempts is
// unset AND the DB lookup for the row fails. The API always populates
// MaxAttempts so this should never trigger for a healthy producer; we keep it
// purely as a safety net to avoid an infinite retry loop on a malformed
// payload.
const chatJobMaxAttemptsFallback = 3

// resultPersistMaxAttempts caps how many times a single result message may be
// re-enqueued by handleResultPersistFailure during a transient DB outage.
// Once the cap is reached we stop re-enqueuing and rely on stale-lock
// recovery to resolve the job; this prevents a sustained outage from piling
// duplicate result messages onto the queue indefinitely.
const resultPersistMaxAttempts = 5

// chatExpiryTTL is the TTL after which a conversation (and all its
// messages and Storage objects) is purged. Anchored on
// `conversations.last_message_at`.
const chatExpiryTTL = 7 * 24 * time.Hour

// chatExpiryReapInterval is how often the reaper goroutine wakes up to
// scan for expired conversations. Sized to amortise scan cost while
// keeping deletion lag well below the day granularity of the TTL.
const chatExpiryReapInterval = 1 * time.Hour

// chatExpiryReapBatch caps how many expired conversations we attempt per
// tick. Repeated ticks make eventual progress when the backlog exceeds
// this batch size.
const chatExpiryReapBatch = 100

// codegenErrorCode is the error_code stored on render_jobs when the
// codegen LLM step fails. It is intentionally generic; the human-readable
// reason is stored in the error column.
const codegenErrorCode = "ERR_CODEGEN_LLM"

// Chat understanding error codes. Persisted on chat_messages.metadata when
// MarkFailed is called and surfaced to the frontend through the SSE stream.
const (
	chatErrInputCode   = "ERR_CHAT_INPUT"
	chatErrLLMCode     = "ERR_CHAT_LLM"
	chatErrPersistCode = "ERR_CHAT_PERSIST"
	chatErrDBCode      = "ERR_CHAT_DB"
)

// workerLogger is the rich slog-compatible interface used by most goroutines
// in this binary. observability/logger.Logger satisfies it. Defining it once
// avoids the 8+ identical anonymous interface declarations that previously
// littered each helper function.
type workerLogger interface {
	Info(string, ...any)
	Warn(string, ...any)
	Error(string, ...any)
}

// dispatchLogger は dispatchJobs のように Warn を呼ばないコードパスで使う。
type dispatchLogger interface {
	Info(string, ...any)
	Error(string, ...any)
}

// errorOnlyLogger は失敗ハンドラ専用ロガー。Info/Warn を呼ばないことを
// 型レベルで明示する。
type errorOnlyLogger interface {
	Error(string, ...any)
}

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
		log := logger.New("development", "error", "go-worker")
		log.Error("failed to load config", "error", err)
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

	// LLM client is required by both codegen and chat_understanding executors.
	llmClient, err := infrallm.NewOpenAIClient(cfg.LLM, log)
	if err != nil {
		log.Error("failed to create llm client", "error", err)
		os.Exit(1)
	}
	codegenSvc := codegen.NewService(llmClient, log)
	chatSvc := usecasechat.NewService(llmClient, log)

	// MinIO + chat_messages repository for the chat_understanding executor:
	// the worker writes the validated LLM output to Storage and flips the
	// row from pending → streaming → completed/failed.
	minioClient, err := miniostore.NewClient(cfg)
	if err != nil {
		log.Error("failed to create minio client", "error", err)
		os.Exit(1)
	}
	chatStorage := miniostore.NewChatStorage(minioClient, cfg.MinIOBucket)
	chatMessages := postgres.NewChatMessageRepository(db)
	conversations := postgres.NewConversationRepository(db)
	chatPubSub := infraredis.NewChatPubSub(rdb)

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
					consumeResult(ctx, repo, repo, queue, inflight, chatPubSub, string(jType), log)
				}
			}
		}
	}()

	// Goroutine: codegen executor (Redis BRPOP jobs:codegen → LLM →
	// CodegenStore + Redis results:codegen). The result consumer above
	// then translates the result message into a DB status transition.
	go runCodegenExecutor(ctx, queue, codegenStore, codegenSvc, log)

	// Goroutine: chat_understanding executor (新 Executor を使用).
	// repo は executorMaxAttemptsGetter (GetJob) と CodegenEnqueuer (CreateJob)
	// の両用途を満たす。
	chatExecutor := usecasechat.NewExecutor(queue, chatStorage, chatMessages, chatPubSub, chatSvc, repo, repo, log)
	go runChatExecutorLoop(ctx, queue, chatExecutor, log)

	// Goroutine: chat expiry reaper. 1h tick tombstones expired conversations,
	// deletes Storage objects, then hard-deletes the conversations row
	// (CASCADE removes chat_messages).
	go runChatExpiryReaper(ctx, conversations, chatMessages, chatStorage, log)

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
	log dispatchLogger,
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
			JobID:       claimed.ID,
			UserID:      claimed.UserID,
			ProjectID:   claimed.ProjectID,
			Type:        string(claimed.Type),
			Input:       claimed.Input,
			Attempt:     claimed.Attempt,
			MaxAttempts: claimed.MaxAttempts,
			CreatedAt:   claimed.CreatedAt,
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
	completer jobResultCompleter,
	getter jobGetter,
	queue resultPopper,
	inflight inflightRemover,
	publisher chatEventPublisher,
	jType string,
	log workerLogger,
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
		if _, err := completer.CompleteJob(ctx, msg.JobID, msg.Attempt, now); err != nil {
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
		// BLOCKER-N1: publish after CompleteJob succeeds only.
		if jType == string(job.TypeCodegen) {
			publishCodegenLifecycleToChat(ctx, getter, publisher, msg, "codegen_done", "", "", log)
		}
	case "failed":
		if jType == string(job.TypeChatUnderstanding) {
			retried, err := completer.RequeueRunningJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error)
			if err == nil {
				inflight.Remove(msg.JobID)
				log.Warn("chat job retry scheduled",
					"job_id", msg.JobID,
					"attempt", msg.Attempt,
					"next_run_at", retried.NextRunAt,
					"error_code", msg.ErrorCode,
					"error", msg.Error,
				)
				return
			}
			if !errors.Is(err, postgres.ErrNotFound) {
				handleResultPersistFailure(ctx, queue, inflight, jType, msg, err, log)
				return
			}
		}
		if _, err := completer.FailJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error); err != nil {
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
		// BLOCKER-N1: publish after FailJob succeeds only.
		if jType == string(job.TypeCodegen) {
			publishCodegenLifecycleToChat(ctx, getter, publisher, msg, "codegen_failed", msg.ErrorCode, msg.Error, log)
		}
	default:
		// Unknown status indicates a producer bug; we cannot replay safely.
		// Release the lease so the stale-lock reconciler can recover the
		// job — without this, heartbeat would refresh locked_at forever.
		log.Error("unknown result status; releasing lease for stale-lock recovery",
			"job_id", msg.JobID, "status", msg.Status)
		inflight.Remove(msg.JobID)
	}
}

// publishCodegenLifecycleToChat looks up the AssistantMessageID from the
// codegen job's input and publishes a lifecycle event to the chat SSE channel.
// If GetJob fails or the input cannot be unmarshalled, the error is logged and
// the function returns without publishing (non-fatal: the SSE recheck machine
// will surface the final state on the next poll).
func publishCodegenLifecycleToChat(
	ctx context.Context,
	getter jobGetter,
	publisher chatEventPublisher,
	msg *infraredis.ResultMessage,
	phase, errCode, errMsg string,
	log workerLogger,
) {
	j, err := getter.GetJob(ctx, msg.JobID)
	if err != nil {
		log.Warn("publishCodegenLifecycleToChat: GetJob failed; skipping SSE publish",
			"job_id", msg.JobID, "error", err)
		return
	}

	var input struct {
		AssistantMessageID string `json:"assistant_message_id"`
	}
	if err := json.Unmarshal(j.Input, &input); err != nil {
		log.Warn("publishCodegenLifecycleToChat: unmarshal input failed; skipping SSE publish",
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
		log.Warn("publishCodegenLifecycleToChat: publish failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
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
	log workerLogger,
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
	log workerLogger,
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
	log errorOnlyLogger,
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

// chatJobExecutor は usecasechat.Executor の Execute メソッドを持つ最小インタフェース。
// main_test での unit test を可能にするための seam。
type chatJobExecutor interface {
	Execute(ctx context.Context, msg *infraredis.JobMessage)
}

// runChatExecutorLoop は chat_understanding キューを BRPOP で読み取り、
// Executor.Execute に委譲するループ。キューが空の場合は chatJobPopTimeout だけ待機する。
func runChatExecutorLoop(
	ctx context.Context,
	queue *infraredis.Queue,
	executor chatJobExecutor,
	log workerLogger,
) {
	const jType = string(job.TypeChatUnderstanding)
	for {
		if ctx.Err() != nil {
			return
		}
		msg, err := queue.PopJob(ctx, jType, chatJobPopTimeout)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Error("pop chat job failed", "error", err)
			continue
		}
		if msg == nil {
			continue
		}
		executor.Execute(ctx, msg)
	}
}

// runChatUnderstandingExecutor pulls jobs from vodai:jobs:chat_understanding,
// runs the conversation understanding LLM, persists the validated body to
// MinIO, marks the chat_messages row completed, and pushes a ResultMessage
// to vodai:results:chat_understanding so the existing result consumer
// transitions the DB row.
//
// On any failure path the handler pushes a "failed" ResultMessage so the
// render_jobs row exits running. Only the final attempt records the error on
// chat_messages.metadata and publishes a terminal SSE failure; earlier attempts
// are requeued without showing a false terminal state to the user.
//
// Streaming chunk publication to Redis Pub/Sub is added in the SSE step
// (see implementation-order #25); for now the body is delivered as a
// single payload at completion.
func runChatUnderstandingExecutor(
	ctx context.Context,
	queue *infraredis.Queue,
	storage *miniostore.ChatStorage,
	msgRepo *postgres.ChatMessageRepository,
	pubsub *infraredis.ChatPubSub,
	svc *usecasechat.Service,
	jobRepo *postgres.JobRepository,
	log workerLogger,
) {
	const jType = string(job.TypeChatUnderstanding)
	for {
		if ctx.Err() != nil {
			return
		}
		msg, err := queue.PopJob(ctx, jType, chatJobPopTimeout)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			log.Error("pop chat job failed", "error", err)
			continue
		}
		if msg == nil {
			continue
		}
		executeChatUnderstandingJob(ctx, queue, storage, msgRepo, pubsub, svc, jobRepo, msg, log)
	}
}

func executeChatUnderstandingJob(
	ctx context.Context,
	queue *infraredis.Queue,
	storage *miniostore.ChatStorage,
	msgRepo *postgres.ChatMessageRepository,
	pubsub *infraredis.ChatPubSub,
	svc *usecasechat.Service,
	jobRepo *postgres.JobRepository,
	msg *infraredis.JobMessage,
	log workerLogger,
) {
	var input chat.JobInput
	if err := json.Unmarshal(msg.Input, &input); err != nil {
		log.Error("decode chat input failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		pushChatFailure(ctx, queue, msg, chatErrInputCode, err.Error(), log)
		return
	}

	// pending → streaming. The streamingMsg.Attempt value is the
	// authoritative retry generation for everything that follows: storage key,
	// MarkCompleted, and any MarkFailed for this attempt's failures. A
	// MarkStreaming error means the row was not advanced, so the row is at
	// whatever attempt the previous successful MarkStreaming (if any) left
	// it. On a retried job (msg.Attempt > 1) that is typically >= 1, so a
	// hardcoded 0 here would make the final-attempt MarkFailed mismatch and
	// silently drop as stale, leaving the message in a non-terminal state
	// (typically streaming) even though retries have been exhausted. Re-read
	// the row to learn the current attempt; if the lookup itself fails, fall
	// back to 0 — the worst case is one orphan terminal-failure miss, but
	// the job result is still pushed so render_jobs exits running.
	streamingMsg, err := msgRepo.MarkStreaming(ctx, input.AssistantMessageID)
	if err != nil {
		log.Error("mark streaming failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		expectedAttempt := 0
		if existing, fetchErr := msgRepo.GetByID(ctx, input.AssistantMessageID, input.UserID); fetchErr == nil {
			expectedAttempt = existing.Attempt
		} else {
			log.Warn("fetch chat message after MarkStreaming failure failed; using attempt=0",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", fetchErr)
		}
		handleChatAttemptFailure(ctx, queue, msgRepo, jobRepo, pubsub, msg, input.AssistantMessageID, expectedAttempt, chatErrDBCode, err.Error(), log)
		return
	}
	messageAttempt := streamingMsg.Attempt

	var workspace llm.WorkspaceContext
	if len(input.Workspace) > 0 {
		if err := json.Unmarshal(input.Workspace, &workspace); err != nil {
			log.Warn("decode workspace failed; continuing with empty workspace",
				"job_id", msg.JobID, "error", err)
		}
	}

	result, err := svc.Run(ctx, llm.ChatRequest{
		UserMessage: input.UserMessage,
		Workspace:   workspace,
		ProjectID:   input.ProjectID,
		UserID:      input.UserID,
	})
	if err != nil {
		log.Warn("chat understanding llm failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		handleChatAttemptFailure(ctx, queue, msgRepo, jobRepo, pubsub, msg, input.AssistantMessageID, messageAttempt, chatErrLLMCode, err.Error(), log)
		return
	}

	key := miniostore.ChatMessageAttemptKey(input.UserID, input.ProjectID, input.ConversationID, input.AssistantMessageID, messageAttempt)
	payload := miniostore.ChatPayload{
		Content:      result.Chat.Content,
		ResponseType: string(result.Chat.ResponseType),
	}
	if result.Chat.Requirements != nil {
		raw, marshalErr := json.Marshal(result.Chat.Requirements)
		if marshalErr == nil {
			payload.Requirements = raw
		}
	}
	if len(result.Chat.RelevantFiles) > 0 {
		payload.RelevantFiles = result.Chat.RelevantFiles
	}

	if err := storage.Save(ctx, key, payload); err != nil {
		log.Error("save chat result failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		handleChatAttemptFailure(ctx, queue, msgRepo, jobRepo, pubsub, msg, input.AssistantMessageID, messageAttempt, chatErrPersistCode, err.Error(), log)
		return
	}

	completedMeta := map[string]any{
		"response_type": string(result.Chat.ResponseType),
	}
	if result.Chat.Requirements != nil {
		completedMeta["requirements"] = result.Chat.Requirements
	}
	if len(result.Chat.RelevantFiles) > 0 {
		completedMeta["relevant_files"] = result.Chat.RelevantFiles
	}

	// code_request: enqueue a codegen job and surface the codegen_job_id
	// (or codegen_error) on the assistant message metadata. Failure here
	// does not roll back the chat reply — the user still sees the
	// natural-language response.
	if result.Chat.ResponseType == llm.ResponseTypeCodeRequest && result.Chat.Requirements != nil {
		var workspaceForCodegen llm.WorkspaceContext
		if len(input.Workspace) > 0 {
			_ = json.Unmarshal(input.Workspace, &workspaceForCodegen)
		}
		codegenInput := codegen.JobInput{
			UserID:        input.UserID,
			ProjectID:     input.ProjectID,
			Workspace:     workspaceForCodegen,
			Requirements:  *result.Chat.Requirements,
			RelevantFiles: result.Chat.RelevantFiles,
		}
		codegenInputJSON, marshalErr := json.Marshal(codegenInput)
		if marshalErr != nil {
			log.Error("marshal codegen input failed",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", marshalErr)
			completedMeta["codegen_error"] = marshalErr.Error()
		} else {
			created, createErr := jobRepo.CreateJob(ctx, postgres.CreateJobParams{
				UserID:      input.UserID,
				ProjectID:   input.ProjectID,
				Type:        job.TypeCodegen,
				Status:      job.StatusQueued,
				Priority:    0,
				MaxAttempts: codegenJobMaxAttemptsFromChat,
				Input:       codegenInputJSON,
			})
			if createErr != nil {
				log.Error("enqueue codegen from chat failed",
					"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", createErr)
				completedMeta["codegen_error"] = createErr.Error()
			} else {
				log.Info("codegen enqueued from chat",
					"chat_job_id", msg.JobID,
					"codegen_job_id", created.ID,
					"message_id", input.AssistantMessageID,
				)
				completedMeta["codegen_job_id"] = created.ID
			}
		}
	}

	metaJSON, marshalErr := json.Marshal(completedMeta)
	if marshalErr != nil {
		// completedMeta は string キーの map なので通常 Marshal は失敗しないが、
		// 失敗時に nil を NOT NULL 制約に流すと DB エラーが silent になる。
		log.Error("marshal completed metadata failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", marshalErr)
		pushChatFailure(ctx, queue, msg, chatErrDBCode, marshalErr.Error(), log)
		return
	}
	if _, err := msgRepo.MarkCompleted(ctx, input.AssistantMessageID, messageAttempt, key, metaJSON); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			// Stale: a newer attempt has already advanced or completed the
			// row, so this attempt's body must not become visible. Remove
			// the orphan Storage object and exit quietly — do not publish
			// a failure (it would override the newer generation's result)
			// and do not mark failed (same reason). Still push a failed
			// result so this job row transitions out of running.
			if delErr := storage.Delete(ctx, key); delErr != nil {
				log.Warn("delete stale chat attempt body failed",
					"job_id", msg.JobID, "message_id", input.AssistantMessageID, "key", key, "error", delErr)
			}
			log.Warn("mark completed discarded for stale chat attempt",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "attempt", messageAttempt)
			pushChatFailure(ctx, queue, msg, chatErrDBCode, err.Error(), log)
			return
		}
		// Non-stale failure: the UPDATE almost certainly never reached the
		// DB, so the row is still streaming with no content_storage_key
		// pointer at this body. The next retry writes to a fresh attempt
		// key, leaving this attempt's object reachable from neither the
		// row nor StorageKeysByConversation — a permanent reaper-invisible
		// orphan. Best-effort delete to avoid the leak; if the rare case
		// "UPDATE applied but ack lost" actually happened, the user can
		// re-send to recover.
		log.Error("mark completed failed; falling back to failed result",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		if delErr := storage.Delete(ctx, key); delErr != nil {
			log.Warn("delete unreferenced chat attempt body failed",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "key", key, "error", delErr)
		}
		// Only publish a terminal failed event on the final job attempt so
		// in-progress retries don't surface a false failure.
		if msg.Attempt >= resolveChatMaxAttempts(ctx, jobRepo, msg, log) {
			publishChatFailed(ctx, pubsub, input.AssistantMessageID, chatErrDBCode, err.Error(), log)
		}
		pushChatFailure(ctx, queue, msg, chatErrDBCode, err.Error(), log)
		return
	}

	// Notify any active SSE subscribers so they can close immediately
	// instead of waiting for the next poll. New subscribers connecting
	// after this point pick up status=completed from DB and read the
	// body from Storage.
	doneEvent := infraredis.ChatEvent{
		Type:     infraredis.ChatEventDone,
		Status:   "completed",
		Content:  result.Chat.Content,
		Metadata: metaJSON,
	}
	if err := pubsub.Publish(ctx, input.AssistantMessageID, doneEvent); err != nil {
		log.Warn("publish chat done event failed",
			"message_id", input.AssistantMessageID, "error", err)
	}

	if err := queue.PushResult(ctx, string(job.TypeChatUnderstanding), infraredis.ResultMessage{
		JobID:   msg.JobID,
		Attempt: msg.Attempt,
		Status:  "done",
	}); err != nil {
		log.Error("push chat done result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}

	log.Info("chat understanding done",
		"job_id", msg.JobID,
		"message_id", input.AssistantMessageID,
		"response_type", result.Chat.ResponseType,
	)
}

// runChatExpiryReaper periodically purges conversations that have been idle
// for longer than chatExpiryTTL or were manually tombstoned. Rows are
// tombstoned before object deletion, so a purge failure can be retried without
// leaving visible conversations that point at deleted Storage bodies.
//
// The first scan runs ~chatExpiryReapInterval after worker start; this
// is intentional so a freshly-restarted worker isn't competing with
// other startup goroutines for the DB. If you need to flush expired
// rows on demand, run a one-shot script that performs the same query.
func runChatExpiryReaper(
	ctx context.Context,
	convRepo *postgres.ConversationRepository,
	msgRepo *postgres.ChatMessageRepository,
	storage *miniostore.ChatStorage,
	log workerLogger,
) {
	ticker := time.NewTicker(chatExpiryReapInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			reapExpiredChats(ctx, convRepo, msgRepo, storage, log)
		}
	}
}

func reapExpiredChats(
	ctx context.Context,
	convRepo *postgres.ConversationRepository,
	msgRepo *postgres.ChatMessageRepository,
	storage *miniostore.ChatStorage,
	log workerLogger,
) {
	cutoff := time.Now().UTC().Add(-chatExpiryTTL)
	expired, err := convRepo.ListExpired(ctx, cutoff, chatExpiryReapBatch)
	if err != nil {
		log.Error("list chat purge candidates failed", "error", err, "cutoff", cutoff)
		return
	}
	if len(expired) == 0 {
		return
	}

	purged := 0
	for _, conv := range expired {
		if ctx.Err() != nil {
			return
		}

		if err := convRepo.Delete(ctx, conv.ID, conv.UserID); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				// Already gone (e.g. another reaper instance or manual
				// delete raced ahead) — count it as purged for telemetry.
				purged++
				continue
			}
			log.Error("reaper conversation tombstone failed",
				"error", err, "conversation_id", conv.ID)
			continue
		}

		keys, err := msgRepo.StorageKeysByConversation(ctx, conv.ID)
		if err != nil {
			log.Error("collect storage keys for reaper failed", "error", err, "conversation_id", conv.ID)
			continue
		}

		storageFailed := false
		for _, key := range keys {
			if err := storage.Delete(ctx, key); err != nil {
				log.Error("reaper storage delete failed",
					"error", err, "conversation_id", conv.ID, "key", key)
				storageFailed = true
				break
			}
		}
		if storageFailed {
			// Leave the tombstoned conversation row so the next tick retries.
			continue
		}

		if err := convRepo.HardDelete(ctx, conv.ID, conv.UserID); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				// Already gone (e.g. another reaper instance or manual
				// delete raced ahead) — count it as purged for telemetry.
				purged++
				continue
			}
			log.Error("reaper conversation hard delete failed",
				"error", err, "conversation_id", conv.ID)
			continue
		}
		purged++
	}

	log.Info("chat expiry reaper tick",
		"cutoff", cutoff,
		"scanned", len(expired),
		"purged", purged,
	)
}

// chatMessageFailer captures the single ChatMessageRepository method we need
// to record a terminal failure. Defining it locally keeps handleChatAttemptFailure
// unit-testable without standing up Postgres. expectedAttempt scopes the
// transition to the failing retry generation.
type chatMessageFailer interface {
	MarkFailed(ctx context.Context, id string, expectedAttempt int, metadata json.RawMessage) (chat.Message, error)
}

// chatEventPublisher is the Pub/Sub seam used to surface terminal failures
// to active SSE subscribers.
type chatEventPublisher interface {
	Publish(ctx context.Context, messageID string, event infraredis.ChatEvent) error
}

// jobResultCompleter transitions a running job to done/failed/requeued.
type jobResultCompleter interface {
	CompleteJob(ctx context.Context, id string, attempt int, now time.Time) (job.Job, error)
	FailJob(ctx context.Context, id string, attempt int, now time.Time, errorCode, errorMsg string) (job.Job, error)
	RequeueRunningJob(ctx context.Context, id string, attempt int, now time.Time, errorCode, errorMsg string) (postgres.RetryJobResult, error)
}

// jobGetter fetches a single job by ID. Used by consumeResult to look up
// AssistantMessageID for codegen jobs before publishing SSE lifecycle events.
type jobGetter interface {
	GetJob(ctx context.Context, id string) (job.Job, error)
}

// resultPopper pops and pushes result messages on the Redis result queue.
type resultPopper interface {
	PopResult(ctx context.Context, jobType string, timeout time.Duration) (*infraredis.ResultMessage, error)
	PushResult(ctx context.Context, jobType string, msg infraredis.ResultMessage) error
}

// chatResultPusher is the Redis result-queue seam used to transition the
// render_jobs row out of running.
type chatResultPusher interface {
	PushResult(ctx context.Context, jobType string, msg infraredis.ResultMessage) error
}

// inflightRemover is the inflightTracker.Remove seam, defined as an
// interface so handleResultPersistFailure is unit-testable without
// constructing a real tracker.
type inflightRemover interface {
	Remove(id string)
}

// jobMaxAttemptsGetter is the JobRepository.GetJob seam used by
// resolveChatMaxAttempts to fall back to the DB row when JobMessage.MaxAttempts
// is missing. Defining it as an interface keeps the DB-backed fallback path
// unit-testable without standing up Postgres.
type jobMaxAttemptsGetter interface {
	GetJob(ctx context.Context, id string) (job.Job, error)
}

func publishChatFailed(
	ctx context.Context,
	pubsub chatEventPublisher,
	messageID, errCode, errMsg string,
	log errorOnlyLogger,
) {
	if err := pubsub.Publish(ctx, messageID, infraredis.ChatEvent{
		Type:      infraredis.ChatEventFailed,
		Status:    "failed",
		Error:     errMsg,
		ErrorCode: errCode,
	}); err != nil {
		log.Error("publish chat failed event failed",
			"message_id", messageID, "error", err)
	}
}

func handleChatAttemptFailure(
	ctx context.Context,
	queue chatResultPusher,
	msgRepo chatMessageFailer,
	jobRepo jobMaxAttemptsGetter,
	pubsub chatEventPublisher,
	msg *infraredis.JobMessage,
	messageID string,
	expectedAttempt int,
	errCode, errMsg string,
	log interface {
		Error(string, ...any)
		Warn(string, ...any)
	},
) {
	maxAttempts := resolveChatMaxAttempts(ctx, jobRepo, msg, log)
	if msg.Attempt >= maxAttempts {
		// Only publish to SSE subscribers when MarkFailed actually
		// transitioned the row. A stale-attempt drop must not surface a
		// failed event, otherwise the active subscriber for the newer
		// retry generation sees a false terminal state.
		if failChatMessage(ctx, msgRepo, messageID, expectedAttempt, errCode, errMsg, log) {
			publishChatFailed(ctx, pubsub, messageID, errCode, errMsg, log)
		}
	} else {
		log.Warn("chat attempt failed; retry pending",
			"job_id", msg.JobID,
			"message_id", messageID,
			"attempt", msg.Attempt,
			"max_attempts", maxAttempts,
			"error_code", errCode,
			"error", errMsg,
		)
	}
	pushChatFailure(ctx, queue, msg, errCode, errMsg, log)
}

// resolveChatMaxAttempts returns the authoritative max_attempts for a chat job.
// JobMessage.MaxAttempts is preferred (no DB round-trip on the hot failure
// path); when the producer omitted it we fall back to the DB row so the
// worker's "is this the final attempt?" decision agrees with the result
// consumer's RequeueRunningJob SQL guard. The constant is the last-resort
// safety net so a malformed payload cannot loop forever.
//
// A DB lookup failure is logged at Error (not Warn): falling back to the
// constant when the DB has a divergent max_attempts re-introduces the
// SQL-guard mismatch this function exists to prevent (e.g. DB row says
// max_attempts=5 → SQL guard allows requeue at attempt=4, but worker uses
// fallback=3 and treats attempt=3 as final). Treating it as an error
// surfaces the inconsistency for operator follow-up.
func resolveChatMaxAttempts(
	ctx context.Context,
	jobRepo jobMaxAttemptsGetter,
	msg *infraredis.JobMessage,
	log errorOnlyLogger,
) int {
	if msg.MaxAttempts > 0 {
		return msg.MaxAttempts
	}
	if jobRepo == nil {
		return chatJobMaxAttemptsFallback
	}
	found, err := jobRepo.GetJob(ctx, msg.JobID)
	if err != nil {
		log.Error("chat job max_attempts lookup failed; using fallback may diverge from SQL guard",
			"job_id", msg.JobID, "error", err)
		return chatJobMaxAttemptsFallback
	}
	if found.MaxAttempts <= 0 {
		return chatJobMaxAttemptsFallback
	}
	return found.MaxAttempts
}

// failChatMessage records a terminal failure on chat_messages. Returns
// true when the row was transitioned, false when the update was discarded
// because the attempt is stale (a newer retry generation has overtaken it)
// or another error occurred. Callers use the boolean to decide whether to
// publish a terminal SSE event — a stale drop must not be surfaced to
// subscribers of the newer attempt.
func failChatMessage(
	ctx context.Context,
	msgRepo chatMessageFailer,
	messageID string,
	expectedAttempt int,
	errCode, errMsg string,
	log interface {
		Error(string, ...any)
		Warn(string, ...any)
	},
) bool {
	meta, _ := json.Marshal(map[string]any{
		"error_code": errCode,
		"error":      errMsg,
	})
	if _, err := msgRepo.MarkFailed(ctx, messageID, expectedAttempt, meta); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			log.Warn("mark chat message failed discarded for stale attempt",
				"message_id", messageID, "attempt", expectedAttempt)
			return false
		}
		log.Error("mark chat message failed failed",
			"message_id", messageID, "error", err)
		return false
	}
	return true
}

func pushChatFailure(
	ctx context.Context,
	queue chatResultPusher,
	msg *infraredis.JobMessage,
	errCode, errMsg string,
	log errorOnlyLogger,
) {
	if err := queue.PushResult(ctx, string(job.TypeChatUnderstanding), infraredis.ResultMessage{
		JobID:     msg.JobID,
		Attempt:   msg.Attempt,
		Status:    "failed",
		Error:     errMsg,
		ErrorCode: errCode,
	}); err != nil {
		log.Error("push chat failed result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}
}

// handleResultPersistFailure is invoked when CompleteJob/FailJob returns a
// non-ErrNotFound error (typically a transient DB failure). Without this,
// the result message has already been popped from Redis and the job stays
// in running forever because the heartbeat keeps refreshing locked_at.
//
// Strategy: re-enqueue the result so a later consumer tick can retry the
// DB update, but bound the re-enqueue count by resultPersistMaxAttempts so
// a sustained outage cannot pile duplicate messages onto the queue. Once
// the cap is reached, or if the re-enqueue itself fails, release the lease
// so stale-lock recovery resolves the job (data on disk is lost for that
// attempt but the job no longer hangs and the result queue stays bounded).
func handleResultPersistFailure(
	ctx context.Context,
	queue chatResultPusher,
	inflight inflightRemover,
	jType string,
	msg *infraredis.ResultMessage,
	cause error,
	log workerLogger,
) {
	msg.PersistAttempts++
	if msg.PersistAttempts >= resultPersistMaxAttempts {
		log.Error("persist result requeue cap reached; releasing lease for stale-lock recovery",
			"job_id", msg.JobID,
			"attempt", msg.Attempt,
			"status", msg.Status,
			"persist_attempts", msg.PersistAttempts,
			"error", cause,
		)
		inflight.Remove(msg.JobID)
		return
	}
	log.Error("persist result failed; requeuing for retry",
		"job_id", msg.JobID,
		"attempt", msg.Attempt,
		"status", msg.Status,
		"persist_attempts", msg.PersistAttempts,
		"error", cause,
	)
	if pushErr := queue.PushResult(ctx, jType, *msg); pushErr != nil {
		log.Error("requeue result failed; releasing lease for stale-lock recovery",
			"job_id", msg.JobID,
			"attempt", msg.Attempt,
			"persist_attempts", msg.PersistAttempts,
			"error", pushErr,
		)
		inflight.Remove(msg.JobID)
	}
}
