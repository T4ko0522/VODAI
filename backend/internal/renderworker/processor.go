package renderworker

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"

	"github.com/T4ko0522/VODAI/backend/internal/config"
)

// Process は queued の render job を 1 件取り出し、ワークスペース再構成→
// Remotion SSR (sandbox)→MinIO 出力アップロードまでを実行する。
//
// 戻り値の bool は「ジョブを 1 件処理したか」（false ならポーラーは sleep 側へ）。
// error は予期しないシステムエラーのみ返し、ジョブ単位の失敗は MarkFailed/MarkDLQ に
// 反映した上で nil を返す（呼び出し元のループは継続）。
func Process(
	ctx context.Context,
	log *slog.Logger,
	cfg *config.RenderWorkerConfig,
	repo JobRepository,
	mc *minio.Client,
	mcSandbox *minio.Client,
	policy SandboxPolicy,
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

	var input RenderJobInput
	if err := json.Unmarshal(job.Input, &input); err != nil {
		msg := SanitizeLogForUser(err.Error())
		_ = repo.MarkDLQ(ctx, job.ID, ErrPermanentManifest, msg)
		jobLog.Error("invalid job input", "error", err)
		return true, nil
	}
	// jobId 採番が Go 側責務になったため、output_key も Go で合成する。
	outputKey := input.ResolveOutputKey(job.UserID, job.ProjectID, job.ID)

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
	if _, err := ReconstructWorkspace(ctx, mc, cfg.MinIOBucket, input.ArtifactManifestKey, inputDir); err != nil {
		msg := SanitizeLogForUser(err.Error())
		_ = repo.MarkDLQ(ctx, job.ID, ErrPermanentManifest, msg)
		jobLog.Error("reconstruct workspace failed", "error", err)
		return true, nil
	}

	// 2. Rewrite media proxy URLs to MinIO presigned URLs
	// sandbox から到達可能な endpoint で署名するため mcSandbox を使う
	if err := RewriteMediaToSignedURLs(ctx, mcSandbox, cfg.MinIOBucket, inputDir); err != nil {
		msg := SanitizeLogForUser(err.Error())
		_ = repo.MarkFailed(ctx, job.ID, ErrTransientNetwork, msg)
		jobLog.Error("rewrite media URLs failed", "error", err)
		return true, nil
	}

	// 3. Create Remotion entry
	if err := CreateRemotionEntry(inputDir, input.CompositionID, input.Width, input.Height, input.FPS); err != nil {
		msg := SanitizeLogForUser(err.Error())
		_ = repo.MarkDLQ(ctx, job.ID, ErrPermanentManifest, msg)
		jobLog.Error("create remotion entry failed", "error", err)
		return true, nil
	}

	// 4. Write render config
	if err := WriteRenderConfig(inputDir, RenderConfig{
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
	result, err := RunSandbox(ctx, jobLog, policy, inputDir, outputDir, repo, job.ID)
	if err != nil {
		msg := SanitizeLogForUser(err.Error())
		_ = repo.MarkFailed(ctx, job.ID, ErrTransientContainer, msg)
		jobLog.Error("sandbox execution failed", "error", err)
		return true, nil
	}

	// Cancelled
	if result.ExitCode == SandboxExitCancelled {
		jobLog.Info("job cancelled")
		return true, nil
	}

	// Container failure
	if result.ExitCode != 0 {
		var classified ClassifiedError
		if result.ExitCode == SandboxExitTimeout {
			classified = ClassifiedError{
				Code:    ErrResourceTimeout,
				Message: "Sandbox timed out",
			}
		} else {
			classified = ClassifyContainerError(result.ExitCode, result.Stderr)
		}
		sanitized := SanitizeLogForUser(classified.Message)
		if IsPermanent(classified.Code) {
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
	inspection, err := InspectArtifact(outputDir, "output.mp4")
	if err != nil {
		_ = repo.MarkDLQ(ctx, job.ID, ErrPermanentArtifact, err.Error())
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

	_, err = mc.PutObject(ctx, cfg.MinIOBucket, outputKey, file, inspection.Bytes, minio.PutObjectOptions{
		ContentType: "video/mp4",
	})
	if err != nil {
		msg := SanitizeLogForUser(err.Error())
		_ = repo.MarkFailed(ctx, job.ID, ErrTransientNetwork, msg)
		jobLog.Error("upload failed", "error", err)
		return true, nil
	}

	// 8. Insert render_outputs
	outputID := uuid.New().String()
	if err := repo.InsertRenderOutput(ctx, outputID, job.UserID, job.ProjectID, job.ID, "mp4", outputKey, inspection.Bytes, nil); err != nil {
		return true, fmt.Errorf("insert render output: %w", err)
	}

	// 9. Mark done
	if err := repo.MarkDone(ctx, job.ID); err != nil {
		return true, fmt.Errorf("mark done: %w", err)
	}

	jobLog.Info("job completed successfully")
	return true, nil
}
