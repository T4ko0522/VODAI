// Command renderworker is the render orchestrator process.
// It polls render jobs from Postgres, prepares workspace files,
// runs Remotion SSR in a disposable Docker sandbox, and uploads
// the resulting mp4 to MinIO.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	logpkg "github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	"github.com/T4ko0522/VODAI/backend/internal/observability/metrics"
	"github.com/T4ko0522/VODAI/backend/internal/renderworker"
	meteringuc "github.com/T4ko0522/VODAI/backend/internal/usecase/metering"
)

func main() {
	cfg, err := config.LoadRenderWorker()
	if err != nil {
		fmt.Fprintf(os.Stderr, "config: %v\n", err)
		os.Exit(1)
	}

	log := logpkg.New(cfg.Env, cfg.LogLevel, "renderworker")
	log.Info("config loaded", cfg.LogSafe()...)

	db, err := postgres.Open(context.Background(), cfg.DatabaseURL)
	if err != nil {
		log.Error("failed to open database", "error", err)
		os.Exit(1)
	}
	defer db.Close()
	repo := postgres.NewJobRepository(db)

	// MinIO リージョン。Region を空のまま PresignedGetObject を呼ぶと
	// minio-go は GetBucketLocation を HTTP で問い合わせてしまうため明示指定する。
	// MinIO 側で MINIO_REGION を非デフォルトにしている環境で署名スコープを揃えるため、
	// cfg.MinIORegion (env: MINIO_REGION, デフォルト "us-east-1") を両クライアントで使う。
	mc, err := minio.New(cfg.MinIOEndpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.MinIOAccessKey, cfg.MinIOSecretKey, ""),
		Secure: cfg.MinIOUseSSL,
		Region: cfg.MinIORegion,
	})
	if err != nil {
		log.Error("failed to create minio client", "error", err)
		os.Exit(1)
	}

	// sandbox 用 presigned URL 専用クライアント。
	// sandbox コンテナ内から名前解決できる endpoint（例: vodai-minio:9000）で署名する。
	// このクライアント自身は HTTP リクエストを行わない（URL 生成のみ）ので
	// renderworker プロセスから同 endpoint への到達性は不要。
	mcSandbox, err := minio.New(cfg.MinIOSandboxEndpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.MinIOAccessKey, cfg.MinIOSecretKey, ""),
		Secure: cfg.MinIOUseSSL,
		Region: cfg.MinIORegion,
	})
	if err != nil {
		log.Error("failed to create minio sandbox client", "error", err)
		os.Exit(1)
	}

	policy := renderworker.SandboxPolicy{
		Image:       cfg.SandboxImage,
		TimeoutMs:   cfg.SandboxTimeoutMs,
		MemoryBytes: cfg.SandboxMemoryBytes,
		NanoCPUs:    cfg.SandboxNanoCPUs,
		PidsLimit:   cfg.SandboxPidsLimit,
		NetworkName: cfg.SandboxNetwork,
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Observability: metrics + best-effort usage_events / audit_logs writers.
	mtr := metrics.New()
	usageWriter := meteringuc.NewUsageWriter(postgres.NewUsageEventRepository(db))
	usageWriter.Start(logpkg.WithLogger(ctx, log))
	defer usageWriter.Stop()
	auditWriter := meteringuc.NewAuditWriter(postgres.NewAuditLogRepository(db))
	auditWriter.Start(logpkg.WithLogger(ctx, log))
	defer auditWriter.Stop()
	obs := renderworker.Observability{Metrics: mtr, Usage: usageWriter, Audit: auditWriter}

	if cfg.MetricsPort != "" {
		mmux := http.NewServeMux()
		mmux.Handle("GET /metrics", mtr.Handler(cfg.MetricsToken, strings.EqualFold(cfg.Env, "production")))
		metricsSrv := &http.Server{
			Addr:              ":" + cfg.MetricsPort,
			Handler:           mmux,
			ReadHeaderTimeout: 5 * time.Second,
		}
		go func() {
			log.Info("renderworker metrics server started", "port", cfg.MetricsPort)
			if serveErr := metricsSrv.ListenAndServe(); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
				log.Error("renderworker metrics server crashed", "error", serveErr)
			}
		}()
		defer func() {
			shutdownCtx, cancelShutdown := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancelShutdown()
			_ = metricsSrv.Shutdown(shutdownCtx)
		}()
	}

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		s := <-sig
		log.Info("received signal, shutting down", "signal", s.String())
		cancel()
	}()

	log.Info("poll loop starting",
		"worker_id", cfg.WorkerID,
		"poll_interval_ms", cfg.PollIntervalMs,
		"sandbox_image", cfg.SandboxImage,
	)

	for {
		select {
		case <-ctx.Done():
			log.Info("shutdown complete")
			return
		default:
		}

		processed, err := renderworker.Process(ctx, log, cfg, repo, mc, mcSandbox, policy, obs)
		if err != nil {
			log.Error("process job error", "error", err)
		}
		if !processed {
			select {
			case <-ctx.Done():
				log.Info("shutdown complete")
				return
			case <-time.After(time.Duration(cfg.PollIntervalMs) * time.Millisecond):
			}
		}
	}
}
