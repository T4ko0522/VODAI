// Command renderworker is the render orchestrator process.
// It polls render jobs from Postgres, prepares workspace files,
// runs Remotion SSR in a disposable Docker sandbox, and uploads
// the resulting mp4 to MinIO.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	logpkg "github.com/T4ko0522/VODAI/backend/internal/observability/logger"
	"github.com/T4ko0522/VODAI/backend/internal/renderworker"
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

		processed, err := processOneJob(ctx, log, cfg, repo, mc, mcSandbox, policy)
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

func processOneJob(
	ctx context.Context,
	log *slog.Logger,
	cfg *config.RenderWorkerConfig,
	repo *postgres.JobRepository,
	mc *minio.Client,
	mcSandbox *minio.Client,
	policy renderworker.SandboxPolicy,
) (bool, error) {
	job, found, err := repo.PickRenderJob(ctx, cfg.WorkerID)
	if err != nil {
		return false, fmt.Errorf("pick job: %w", err)
	}
	if !found {
		return false, nil
	}

	jobLog := log.With("job_id", job.ID, "project_id", job.ProjectID, "user_id", job.UserID)
	jobLog.Info("processing job")

	var input renderworker.RenderJobInput
	if err := json.Unmarshal(job.Input, &input); err != nil {
		msg := renderworker.SanitizeLogForUser(err.Error())
		_ = repo.MarkDLQ(ctx, job.ID, renderworker.ErrPermanentManifest, msg)
		jobLog.Error("invalid job input", "error", err)
		return true, nil
	}

	tmpBase := filepath.Join(os.TempDir(), "renderworker", fmt.Sprintf("%s-%s", job.ID, uuid.New().String()[:8]))
	inputDir := filepath.Join(tmpBase, "input")
	outputDir := filepath.Join(tmpBase, "output")
	defer os.RemoveAll(tmpBase)

	if err := os.MkdirAll(inputDir, 0o755); err != nil {
		return true, fmt.Errorf("mkdir input: %w", err)
	}
	if err := os.MkdirAll(outputDir, 0o755); err != nil {
		return true, fmt.Errorf("mkdir output: %w", err)
	}

	// 1. Reconstruct workspace
	jobLog.Info("reconstructing workspace")
	if _, err := renderworker.ReconstructWorkspace(ctx, mc, cfg.MinIOBucket, input.ArtifactManifestKey, inputDir); err != nil {
		msg := renderworker.SanitizeLogForUser(err.Error())
		_ = repo.MarkDLQ(ctx, job.ID, renderworker.ErrPermanentManifest, msg)
		jobLog.Error("reconstruct workspace failed", "error", err)
		return true, nil
	}

	// 2. Rewrite media proxy URLs to MinIO presigned URLs
	// sandbox から到達可能な endpoint で署名するため mcSandbox を使う
	if err := renderworker.RewriteMediaToSignedURLs(ctx, mcSandbox, cfg.MinIOBucket, inputDir); err != nil {
		msg := renderworker.SanitizeLogForUser(err.Error())
		_ = repo.MarkFailed(ctx, job.ID, renderworker.ErrTransientNetwork, msg)
		jobLog.Error("rewrite media URLs failed", "error", err)
		return true, nil
	}

	// 3. Create Remotion entry
	if err := renderworker.CreateRemotionEntry(inputDir, input.CompositionID, input.Width, input.Height, input.FPS); err != nil {
		msg := renderworker.SanitizeLogForUser(err.Error())
		_ = repo.MarkDLQ(ctx, job.ID, renderworker.ErrPermanentManifest, msg)
		jobLog.Error("create remotion entry failed", "error", err)
		return true, nil
	}

	// 4. Write render config
	if err := renderworker.WriteRenderConfig(inputDir, renderworker.RenderConfig{
		CompositionID: input.CompositionID,
		FPS:           input.FPS,
		Width:         input.Width,
		Height:        input.Height,
		Codec:         input.Codec,
	}); err != nil {
		return true, fmt.Errorf("write render config: %w", err)
	}

	// 5. Run sandbox
	jobLog.Info("running sandbox", "image", policy.Image)
	result, err := renderworker.RunSandbox(ctx, jobLog, policy, inputDir, outputDir, repo, job.ID)
	if err != nil {
		msg := renderworker.SanitizeLogForUser(err.Error())
		_ = repo.MarkFailed(ctx, job.ID, renderworker.ErrTransientContainer, msg)
		jobLog.Error("sandbox execution failed", "error", err)
		return true, nil
	}

	// Cancelled
	if result.ExitCode == -2 {
		jobLog.Info("job cancelled")
		return true, nil
	}

	// Container failure
	if result.ExitCode != 0 {
		var classified renderworker.ClassifiedError
		if result.ExitCode == -1 {
			classified = renderworker.ClassifiedError{
				Code:    renderworker.ErrResourceTimeout,
				Message: "Sandbox timed out",
			}
		} else {
			classified = renderworker.ClassifyContainerError(result.ExitCode, result.Stderr)
		}
		sanitized := renderworker.SanitizeLogForUser(classified.Message)
		if renderworker.IsPermanent(classified.Code) {
			_ = repo.MarkDLQ(ctx, job.ID, classified.Code, sanitized)
		} else {
			_ = repo.MarkFailed(ctx, job.ID, classified.Code, sanitized)
		}
		jobLog.Error("sandbox failed", "code", classified.Code, "message", sanitized)
		// LOG_LEVEL=debug のときだけサニタイズ前の生 stderr/stdout を出す。
		// sanitized は [path]/[url] に置換されて実値が追えないため、詳細調査時に使う。
		jobLog.Debug("sandbox raw output",
			"exit_code", result.ExitCode,
			"stderr", result.Stderr,
			"stdout", result.Stdout,
		)
		return true, nil
	}

	// 6. Inspect artifact
	inspection, err := renderworker.InspectArtifact(outputDir, "output.mp4")
	if err != nil {
		_ = repo.MarkDLQ(ctx, job.ID, renderworker.ErrPermanentArtifact, err.Error())
		jobLog.Error("artifact inspection failed", "error", err)
		return true, nil
	}

	// 7. Upload to MinIO
	jobLog.Info("uploading artifact", "bytes", inspection.Bytes)
	if err := repo.MarkUploading(ctx, job.ID); err != nil {
		return true, fmt.Errorf("mark uploading: %w", err)
	}

	heartbeatCancel := repo.StaleLockHeartbeat(ctx, job.ID, cfg.WorkerID, 30*time.Second)
	defer heartbeatCancel()

	file, err := os.Open(inspection.OutputPath)
	if err != nil {
		return true, fmt.Errorf("open output: %w", err)
	}
	defer file.Close()

	_, err = mc.PutObject(ctx, cfg.MinIOBucket, input.OutputKey, file, inspection.Bytes, minio.PutObjectOptions{
		ContentType: "video/mp4",
	})
	if err != nil {
		msg := renderworker.SanitizeLogForUser(err.Error())
		_ = repo.MarkFailed(ctx, job.ID, renderworker.ErrTransientNetwork, msg)
		jobLog.Error("upload failed", "error", err)
		return true, nil
	}

	// 8. Insert render_outputs
	outputID := uuid.New().String()
	if err := repo.InsertRenderOutput(ctx, outputID, job.UserID, job.ProjectID, job.ID, "mp4", input.OutputKey, inspection.Bytes, nil); err != nil {
		return true, fmt.Errorf("insert render output: %w", err)
	}

	// 9. Mark done
	if err := repo.MarkDone(ctx, job.ID); err != nil {
		return true, fmt.Errorf("mark done: %w", err)
	}

	jobLog.Info("job completed successfully")
	return true, nil
}
