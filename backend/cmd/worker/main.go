// cmd/worker is the Go-side worker binary. After the M1c extraction this
// file is intentionally thin: configuration loading, infra wiring, and
// goroutine launch + shutdown signal handling. All job-loop logic lives in
// internal/usecase/{dispatcher,codegen,chat}.
package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infrallm "github.com/T4ko0522/VODAI/backend/internal/infra/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	usecasechat "github.com/T4ko0522/VODAI/backend/internal/usecase/chat"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/codegen"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/dispatcher"
	usecasepreference "github.com/T4ko0522/VODAI/backend/internal/usecase/preference"
)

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
	extractionCursors := postgres.NewExtractionCursorRepository(db)

	rdb, err := infraredis.NewClient(ctx, cfg.Redis)
	if err != nil {
		log.Error("failed to connect redis", "error", err)
		os.Exit(1)
	}
	defer rdb.Close()
	queue := infraredis.NewQueue(rdb)
	codegenStore := infraredis.NewCodegenStore(rdb)
	chatPubSub := infraredis.NewChatPubSub(rdb)

	// LLM client is required by both codegen and chat_understanding executors.
	llmClient, err := infrallm.NewOpenAIClient(cfg.LLM, log)
	if err != nil {
		log.Error("failed to create llm client", "error", err)
		os.Exit(1)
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
	// dispatch / Redis→DB result consumer.
	go dispatcher.NewRunner(repo, queue, log).Run(ctx)

	// Codegen executor: BRPOP jobs:codegen → LLM → CodegenStore + results:codegen.
	// The dispatcher's result consumer transitions render_jobs from the result message.
	go codegen.NewExecutor(queue, codegenStore, codegenSvc, log).Run(ctx)

	// Chat understanding executor: same shape as codegen but persists the
	// validated chat response to MinIO and updates chat_messages directly.
	// Lifecycle events go to chatPubSub for the SSE endpoint to forward.
	// On code_request the executor enqueues a codegen job through repo so
	// the existing codegen pipeline takes over. Stored preferences are
	// injected into the prompt via preferences (T-10).
	go usecasechat.NewExecutor(queue, chatStorage, chatMessages, chatPubSub, chatSvc, repo, preferences, log).Run(ctx)

	// Chat expiry reaper: 1h tick tombstones expired conversations, deletes
	// Storage objects, then hard-deletes the row (CASCADE removes chat_messages).
	go usecasechat.NewReaper(conversations, chatMessages, chatStorage, log).Run(ctx)

	// Preference extraction: 1h tick scans completed chat messages, extracts
	// durable editing preferences, and updates preference_profiles weights.
	if cfg.PreferenceExtraction {
		go usecasepreference.NewExtractor(
			chatMessages,
			chatStorage,
			preferences,
			extractionCursors,
			llmClient,
			log,
		).Run(ctx)
	}

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	cancel()
	log.Info("worker stopped")
}
