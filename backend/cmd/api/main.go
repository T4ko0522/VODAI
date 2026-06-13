package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/signal"
	"sync/atomic"
	"syscall"
	"time"

	appapi "github.com/T4ko0522/VODAI/backend/internal/app/api"
	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/config"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infrallm "github.com/T4ko0522/VODAI/backend/internal/infra/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	usecasechat "github.com/T4ko0522/VODAI/backend/internal/usecase/chat"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log := logger.New("development", "error", "go-api")
		log.Error("failed to load config", "error", err)
		os.Exit(1)
	}

	log := logger.New(cfg.Env, cfg.LogLevel, "go-api")
	log.Info("config loaded", cfg.LogSafe()...)
	db, err := postgres.Open(context.Background(), cfg.DatabaseURL)
	if err != nil {
		log.Error("failed to open database", "error", err)
		os.Exit(1)
	}
	defer db.Close()

	mux := http.NewServeMux()
	var shuttingDown atomic.Bool

	mux.HandleFunc("/health/live", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	})
	mux.HandleFunc("/health/ready", appapi.ReadyHandler(
		func() bool { return shuttingDown.Load() },
		func(ctx context.Context) error { return db.PingContext(ctx) },
	))

	jobs := postgres.NewJobRepository(db)

	var jwtVerifier *auth.SupabaseVerifier
	if cfg.SupabaseJWTSecret != "" {
		jwtVerifier = auth.NewSupabaseVerifier([]byte(cfg.SupabaseJWTSecret))
		log.Info("supabase jwt verifier enabled")
	} else {
		log.Info("supabase jwt verifier disabled (SUPABASE_JWT_SECRET not set)")
	}

	apiServer := appapi.NewServer(log, jobs, cfg.GoServiceTokens, jwtVerifier)
	apiServer.Register(mux)

	// Redis is required so the codegen result endpoint can read the
	// JSON the worker writes after finishing a codegen job.
	rdb, err := infraredis.NewClient(context.Background(), cfg.Redis)
	if err != nil {
		log.Error("failed to connect redis", "error", err)
		os.Exit(1)
	}
	defer rdb.Close()
	codegenStore := infraredis.NewCodegenStore(rdb)
	chatPubSub := infraredis.NewChatPubSub(rdb)

	// Conversations / chat history endpoints (Storage-backed message bodies).
	minioClient, err := miniostore.NewClient(cfg)
	if err != nil {
		log.Error("failed to create minio client", "error", err)
		os.Exit(1)
	}
	chatStorage := miniostore.NewChatStorage(minioClient, cfg.MinIOBucket)
	manifestStorage := miniostore.NewWorkspaceManifestStorage(minioClient, cfg.MinIOBucket)
	conversations := postgres.NewConversationRepository(db)
	chatMessages := postgres.NewChatMessageRepository(db)
	preferences := postgres.NewPreferenceRepository(db)
	codeArtifacts := postgres.NewCodeArtifactRepository(db)
	conversationHandler := appapi.NewConversationHandler(conversations, chatMessages, chatStorage, log)
	conversationHandler.Register(mux, apiServer.WithAuth)

	// Feedback endpoint reuses the chat preference extraction prompt path.
	llmClient, err := infrallm.NewOpenAIClient(cfg.LLM, log)
	if err != nil {
		log.Error("failed to create llm client", "error", err)
		os.Exit(1)
	}
	feedbackService := usecasechat.NewFeedbackService(
		chatMessages,
		conversations,
		chatStorage,
		llmClient,
		preferences,
		codeArtifacts,
		log,
	)

	// Chat: enqueues chat_understanding jobs; the worker drives the LLM.
	chatHandler := appapi.NewChatHandler(
		conversations,
		chatMessages,
		jobs,
		chatStorage,
		codegenStore,
		chatPubSub,
		feedbackService,
		log,
	)
	chatHandler.Register(mux, apiServer.WithAuth)

	// Storage: workspace manifest など、Frontend に持たせたくない複合操作を担う。
	storageHandler := appapi.NewStorageHandler(manifestStorage, log)
	storageHandler.Register(mux, apiServer.WithAuth)

	handler := appapi.CORSMiddleware(cfg.CORSAllowedOrigins, mux)

	server := &http.Server{
		Addr:              ":" + cfg.APIPort,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}

	go func() {
		log.Info("api server started", "port", cfg.APIPort, "env", cfg.Env)
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("api server crashed", "error", err)
			os.Exit(1)
		}
	}()

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	shuttingDown.Store(true)

	ctx, cancel := context.WithTimeout(context.Background(), time.Duration(cfg.ShutdownTimeoutSeconds)*time.Second)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		log.Error("api shutdown failed", "error", err)
		os.Exit(1)
	}
	log.Info("api server stopped")
}
