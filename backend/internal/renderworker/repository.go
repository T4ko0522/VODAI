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
	// PickRenderJob は queued の render ジョブを 1 件取り出す。
	// maxRunningPerUser は同一ユーザーの同時実行上限で、running/uploading の
	// ジョブ数が上限に達しているユーザーのジョブは候補から除外される。
	PickRenderJob(ctx context.Context, workerID string, maxRunningPerUser int) (job.Job, bool, error)
	MarkUploading(ctx context.Context, id string) error
	MarkDone(ctx context.Context, id string) error
	MarkFailed(ctx context.Context, id, errorCode, errorMessage string) error
	MarkDLQ(ctx context.Context, id, errorCode, errorMessage string) error
	MarkCancelled(ctx context.Context, id string) error
	GetJobStatus(ctx context.Context, id string) (job.Status, error)
	// InsertRenderOutput は render_outputs へ 1 行挿入する。sha256Hex は
	// アップロード前に算出した成果物の SHA-256 (hex 64 桁)。
	InsertRenderOutput(
		ctx context.Context,
		id, userID, projectID, jobID, kind, objectKey string,
		bytes int64,
		durationMs *int,
		sha256Hex string,
	) error
	StaleLockHeartbeat(
		ctx context.Context,
		id, workerID string,
		interval time.Duration,
	) (cancel func())
}
