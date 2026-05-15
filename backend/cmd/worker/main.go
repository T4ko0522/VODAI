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

// resultPusher is the Redis result-queue seam used to re-enqueue persist-failed results.
type resultPusher interface {
	PushResult(ctx context.Context, jobType string, msg infraredis.ResultMessage) error
}

// inflightRemover is the inflightTracker.Remove seam, defined as an
// interface so handleResultPersistFailure is unit-testable without
// constructing a real tracker.
type inflightRemover interface {
	Remove(id string)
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
	queue resultPusher,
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
