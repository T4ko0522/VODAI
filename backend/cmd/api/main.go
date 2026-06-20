package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	appapi "github.com/T4ko0522/VODAI/backend/internal/app/api"
	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/config"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	"github.com/T4ko0522/VODAI/backend/internal/observability/metrics"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/metering"
)

// queueDepthInterval is how often the queue-depth gauge is refreshed from
// Redis LLEN. Cheap O(1) calls, so a tight-ish interval keeps the gauge fresh
// without load.
const queueDepthInterval = 15 * time.Second

// meteredQueues are the job queues whose depth is published as the
// vodai_queue_depth gauge.
var meteredQueues = []string{"chat_understanding", "codegen", "analyze", "render", "plan"}

func main() {
	cfg, err := config.Load()
	if err != nil {
		log := logger.New("development", "error", "go-api")
		log.Error("failed to load config", "error", err)
		os.Exit(1)
	}

	log := logger.New(cfg.Env, cfg.LogLevel, "go-api")
	log.Info("config loaded", cfg.LogSafe()...)

	// CORS fail-fast: 本番で CORS_ALLOWED_ORIGINS が空だと CORSMiddleware は
	// allowAll モード (任意 Origin を echo + Allow-Credentials: true) で起動し、
	// 実質 "*" 同等で CSRF の入り口になる。production では明示を必須とする。
	if cfg.Env == "production" && len(cfg.CORSAllowedOrigins) == 0 {
		log.Error("CORS_ALLOWED_ORIGINS must be set when ENV=production")
		os.Exit(1)
	}

	db, err := postgres.Open(context.Background(), cfg.DatabaseURL)
	if err != nil {
		log.Error("failed to open database", "error", err)
		os.Exit(1)
	}
	defer db.Close()

	// Observability: Prometheus collectors + best-effort metering writers.
	// rootCtx scopes the writer drain goroutines and the queue-depth ticker;
	// it is cancelled on shutdown so they exit cleanly before drain.
	rootCtx, rootCancel := context.WithCancel(context.Background())
	defer rootCancel()

	mtr := metrics.New()
	appapi.SetRouteNormalizer(metrics.NormalizeRoute)

	usageWriter := metering.NewUsageWriter(postgres.NewUsageEventRepository(db))
	usageWriter.Start(logger.WithLogger(rootCtx, log))
	defer usageWriter.Stop()
	auditWriter := metering.NewAuditWriter(postgres.NewAuditLogRepository(db))
	auditWriter.Start(logger.WithLogger(rootCtx, log))
	defer auditWriter.Stop()

	mux := http.NewServeMux()
	var shuttingDown atomic.Bool

	mux.Handle("GET /metrics", mtr.Handler(cfg.MetricsToken, strings.EqualFold(cfg.Env, "production")))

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

	apiServer := appapi.NewServer(log, jobs, cfg.GoServiceTokens, jwtVerifier).
		WithMetrics(mtr).
		WithAudit(auditWriter)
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

	// Queue-depth gauge: periodically publish Redis LLEN for each job queue.
	// Cheap O(1) LLEN calls; failures are logged and the loop continues so a
	// transient Redis blip never stalls the API.
	queue := infraredis.NewQueue(rdb)
	go func() {
		ticker := time.NewTicker(queueDepthInterval)
		defer ticker.Stop()
		for {
			select {
			case <-rootCtx.Done():
				return
			case <-ticker.C:
				for _, q := range meteredQueues {
					n, lenErr := queue.Len(rootCtx, q)
					if lenErr != nil {
						logger.FromContext(logger.WithLogger(rootCtx, log)).
							Warn("queue depth read failed", "queue", q, "error", lenErr)
						continue
					}
					mtr.SetQueueDepth(q, float64(n))
				}
			}
		}
	}()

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
	conversationHandler := appapi.NewConversationHandler(conversations, chatMessages, chatStorage, log).
		WithAudit(auditWriter)
	conversationHandler.Register(mux, apiServer.WithAuth)

	// Chat: enqueues chat_understanding jobs; the worker drives the LLM.
	chatHandler := appapi.NewChatHandler(conversations, chatMessages, jobs, chatStorage, codegenStore, chatPubSub, log)
	chatHandler.Register(mux, apiServer.WithAuth)

	// Storage: workspace manifest など、Frontend に持たせたくない複合操作を担う。
	storageHandler := appapi.NewStorageHandler(manifestStorage, log).
		WithAudit(auditWriter)
	storageHandler.Register(mux, apiServer.WithAuth)

	// Rate limit: Next.js 認証 EP が委譲する Redis ベースの sliding-window 判定。
	rateLimiter := infraredis.NewRateLimiter(rdb)
	rateLimitHandler := appapi.NewRateLimitHandler(rateLimiter, log)
	rateLimitHandler.Register(mux, apiServer.WithAuth)

	// Middleware chain (outermost first): CORS → request logging → mux.
	// CORS must wrap everything so preflight short-circuits before any
	// per-request logging; RequestLogging assigns/echoes X-Request-ID and
	// binds a request-scoped logger before handlers (incl. WithAuth) run.
	handler := appapi.CORSMiddleware(cfg.CORSAllowedOrigins, appapi.RequestLogging(log, mtr, mux))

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
