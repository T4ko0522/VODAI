package main

import (
	"context"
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
	"github.com/T4ko0522/VODAI/backend/internal/usecase/dispatcher"
)

const (
	workerID          = "go-worker-dispatcher"
	staleLockTTL      = 2 * time.Minute
	reconcileInterval = 30 * time.Second
	dispatchInterval  = 2 * time.Second
	resultPopTimeout  = 5 * time.Second
	// heartbeatInterval must stay well below staleLockTTL so dispatched
	// jobs whose actual processing happens in the Python worker are kept
	// alive even when their analyze run takes minutes.
	heartbeatInterval = 30 * time.Second
)

// dispatchableTypes lists job types that should be dispatched to Redis.
// codegen and chat_understanding are dispatched here and consumed by
// in-process executor goroutines; analyze is consumed by the Python worker.
var dispatchableTypes = []job.Type{job.TypeAnalyze, job.TypeCodegen, job.TypeChatUnderstanding}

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
						job.StaleLockErrorCode, "stale lock detected by reconciler",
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
	go codegen.NewExecutor(queue, codegenStore, codegenSvc, log).Run(ctx)

	// Goroutine: chat_understanding executor. Same shape as codegen but
	// persists the validated chat response to MinIO and updates the
	// chat_messages row (status=completed) instead of writing to a Redis
	// CodegenStore. Lifecycle events are published to chatPubSub so the
	// SSE endpoint can forward them to the frontend. When the response
	// classifies as code_request the executor also enqueues a codegen
	// job through `repo` so the existing codegen pipeline takes over.
	go usecasechat.NewExecutor(queue, chatStorage, chatMessages, chatPubSub, chatSvc, repo, log).Run(ctx)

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
	repo *postgres.JobRepository,
	queue *infraredis.Queue,
	inflight *inflightTracker,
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
			dispatcher.HandleResultPersistFailure(ctx, queue, inflight, jType, msg, err, log)
			return
		}
		inflight.Remove(msg.JobID)
		log.Info("job completed", "job_id", msg.JobID, "attempt", msg.Attempt, "result_path", msg.ResultPath)
	case "failed":
		if jType == string(job.TypeChatUnderstanding) {
			retried, err := repo.RequeueRunningJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error)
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
				dispatcher.HandleResultPersistFailure(ctx, queue, inflight, jType, msg, err, log)
				return
			}
		}
		if _, err := repo.FailJob(ctx, msg.JobID, msg.Attempt, now, msg.ErrorCode, msg.Error); err != nil {
			if errors.Is(err, postgres.ErrNotFound) {
				log.Warn("fail result discarded (no matching running attempt)",
					"job_id", msg.JobID, "attempt", msg.Attempt)
				return
			}
			dispatcher.HandleResultPersistFailure(ctx, queue, inflight, jType, msg, err, log)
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





