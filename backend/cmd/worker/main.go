// cmd/worker is the Go-side worker binary. After the M1c extraction this
// file is intentionally thin: configuration loading, infra wiring, and
// goroutine launch + shutdown signal handling. All job-loop logic lives in
// internal/usecase/{dispatcher,codegen,chat}.
package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	"github.com/T4ko0522/VODAI/backend/internal/domain/metering"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infrallm "github.com/T4ko0522/VODAI/backend/internal/infra/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	"github.com/T4ko0522/VODAI/backend/internal/observability/metrics"
	usecasechat "github.com/T4ko0522/VODAI/backend/internal/usecase/chat"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/codegen"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/dispatcher"
	meteringuc "github.com/T4ko0522/VODAI/backend/internal/usecase/metering"
)

// queueDepthInterval is how often the worker refreshes the queue-depth gauge.
const queueDepthInterval = 15 * time.Second

// meteredQueues are the job queues whose depth the worker publishes.
var meteredQueues = []string{"chat_understanding", "codegen", "analyze", "render", "plan"}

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
	chatMessages := postgres.NewChatMessageRepository(db)
	conversations := postgres.NewConversationRepository(db)
	preferences := postgres.NewPreferenceRepository(db)

	rdb, err := infraredis.NewClient(ctx, cfg.Redis)
	if err != nil {
		log.Error("failed to connect redis", "error", err)
		os.Exit(1)
	}
	defer rdb.Close()
	queue := infraredis.NewQueue(rdb)
	codegenStore := infraredis.NewCodegenStore(rdb)
	chatPubSub := infraredis.NewChatPubSub(rdb)

	// Observability: metrics + best-effort usage_events writer. The worker is
	// where LLM/render usage and counters originate.
	mtr := metrics.New()
	baseCtx := logger.WithLogger(ctx, log)
	usageWriter := meteringuc.NewUsageWriter(postgres.NewUsageEventRepository(db))
	usageWriter.Start(baseCtx)
	defer usageWriter.Stop()

	// LLM client is required by both codegen and chat_understanding executors.
	llmClient, err := infrallm.NewOpenAIClient(cfg.LLM, log)
	if err != nil {
		log.Error("failed to create llm client", "error", err)
		os.Exit(1)
	}
	llmClient.WithObservability(mtr, usageWriter, metering.PlatformWorker)

	// Queue-depth gauge: periodic Redis LLEN per job queue.
	go func() {
		ticker := time.NewTicker(queueDepthInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				for _, q := range meteredQueues {
					n, lenErr := queue.Len(ctx, q)
					if lenErr != nil {
						logger.FromContext(baseCtx).Warn("queue depth read failed", "queue", q, "error", lenErr)
						continue
					}
					mtr.SetQueueDepth(q, float64(n))
				}
			}
		}
	}()

	// /metrics listener (opt-in via METRICS_PORT). Guarded by METRICS_TOKEN.
	if cfg.MetricsPort != "" {
		mmux := http.NewServeMux()
		mmux.Handle("GET /metrics", mtr.Handler(cfg.MetricsToken, strings.EqualFold(cfg.Env, "production")))
		metricsSrv := &http.Server{
			Addr:              ":" + cfg.MetricsPort,
			Handler:           mmux,
			ReadHeaderTimeout: 5 * time.Second,
		}
		go func() {
			log.Info("worker metrics server started", "port", cfg.MetricsPort)
			if serveErr := metricsSrv.ListenAndServe(); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
				log.Error("worker metrics server crashed", "error", serveErr)
			}
		}()
		defer func() {
			shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancelShutdown()
			_ = metricsSrv.Shutdown(shutdownCtx)
		}()
	}
	codegenSvc := codegen.NewService(llmClient, log)
	chatSvc := usecasechat.NewService(llmClient, log)

	minioClient, err := miniostore.NewClient(cfg)
	if err != nil {
		log.Error("failed to create minio client", "error", err)
		os.Exit(1)
	}
	chatStorage := miniostore.NewChatStorage(minioClient, cfg.MinIOBucket)

	log.Info("worker started", "concurrency", cfg.Concurrency, "env", cfg.Env)

	// Dispatcher owns: stale lock reconciler / lease heartbeat / DB→Redis
	// dispatch / Redis→DB result consumer. M1b BLOCKER-N1: codegen lifecycle
	// (codegen_done / codegen_failed) を `CompleteJob` / `FailJob` 成功後に
	// chatPubSub へ publish するため、Runner に chatPubSub を渡す。
	go dispatcher.NewRunner(repo, queue, chatPubSub, log).Run(ctx)

	// Codegen executor: BRPOP jobs:codegen → LLM → CodegenStore + results:codegen.
	// The dispatcher's result consumer transitions render_jobs from the result message.
	go codegen.NewExecutor(queue, codegenStore, codegenSvc, log).Run(ctx)

	// Chat understanding executor: same shape as codegen but persists the
	// validated chat response to MinIO and updates chat_messages directly.
	// Lifecycle events go to chatPubSub for the SSE endpoint to forward.
	// On code_request the executor enqueues a codegen job through repo so
	// the existing codegen pipeline takes over. Stored preferences are
	// injected into the prompt via preferences (T-10).
	// repo は executorMaxAttemptsGetter (GetJob) と CodegenEnqueuer
	// (CreateJob) の両方を満たす。
	go usecasechat.NewExecutor(queue, chatStorage, chatMessages, chatPubSub, chatSvc, repo, repo, preferences, log).Run(ctx)

	// Chat expiry reaper: 1h tick tombstones expired conversations, deletes
	// Storage objects, then hard-deletes the row (CASCADE removes chat_messages).
	go usecasechat.NewReaper(conversations, chatMessages, chatStorage, log).Run(ctx)

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	cancel()
	log.Info("worker stopped")
}
