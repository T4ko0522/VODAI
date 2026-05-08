package renderworker

import (
	"context"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
)

// JobRepository は renderworker が依存する render_jobs / render_outputs への
// 操作を抽象化する。infra/postgres.JobRepository が実装する想定。
//
// internal/renderworker は infra/postgres を直接 import せずこの interface
// だけを参照することで、cmd/ 配下に組み立てのみが残り、
// ビジネスロジックを internal/ 内に閉じ込められる。
type JobRepository interface {
	PickRenderJob(ctx context.Context, workerID string) (job.Job, bool, error)
	MarkUploading(ctx context.Context, id string) error
	MarkDone(ctx context.Context, id string) error
	MarkFailed(ctx context.Context, id, errorCode, errorMessage string) error
	MarkDLQ(ctx context.Context, id, errorCode, errorMessage string) error
	MarkCancelled(ctx context.Context, id string) error
	GetJobStatus(ctx context.Context, id string) (job.Status, error)
	InsertRenderOutput(
		ctx context.Context,
		id, userID, projectID, jobID, kind, objectKey string,
		bytes int64,
		durationMs *int,
	) error
	StaleLockHeartbeat(
		ctx context.Context,
		id, workerID string,
		interval time.Duration,
	) (cancel func())
}
