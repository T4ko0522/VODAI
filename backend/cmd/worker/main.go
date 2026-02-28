package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		os.Exit(1)
	}

	log := logger.New(cfg.Env, cfg.LogLevel, "go-worker")
	log.Info("config loaded", "config", cfg.LogSafe())
	log.Info("worker started", "concurrency", cfg.Concurrency, "env", cfg.Env)
	db, err := postgres.Open(context.Background(), cfg.DatabaseURL)
	if err != nil {
		log.Error("failed to open database", "error", err)
		os.Exit(1)
	}
	defer db.Close()
	repo := postgres.NewJobRepository(db)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	const staleLockTTL = 2 * time.Minute
	const staleLockErrorCode = "ERR_RESOURCE_STALE_LOCK"

	go func() {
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
						ctx,
						stale.ID,
						time.Now().UTC(),
						staleLockErrorCode,
						"stale lock detected by reconciler",
					)
					if err != nil {
						log.Error("stale lock recovery failed", "error", err, "job_id", stale.ID)
						continue
					}
					log.Info("stale lock recovered", "job_id", recovered.ID, "new_status", recovered.Status, "attempt", recovered.Attempt)
				}
				log.Debug("worker heartbeat", "stale_job_count", len(staleJobs))
			}
		}
	}()

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	<-sig
	cancel()
	log.Info("worker stopped")
}
