package postgres

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
)

// PickRenderJob は queued 状態の render ジョブを 1 件取得し、running に遷移する。
// FOR UPDATE SKIP LOCKED で排他制御。ジョブがなければ (job.Job{}, false, nil) を返す。
//
// 同パッケージの ClaimQueuedJob (analyze/codegen/plan 用) との差分:
//
//   - 2-phase で実装している。SELECT で行を取り、続く UPDATE で finished_at を
//     NULL に戻すため。render ジョブは CHECK 制約 finished_at >= started_at を
//     持ち、リトライで started_at を更新する際に古い finished_at が残ると
//     違反する。1-phase の RETURNING ではクリア前後の比較が表せないため
//     2-phase にする。
//
//   - attempt をインクリメントしない。render は MarkFailed → re-queue 経由で
//     attempt を進める設計（retry ループは backoff 込みで scheduler 側）。
//     ClaimQueuedJob は worker 側でクレーム時に attempt を進める。
//
// maxRunningPerUser: 同一 user_id のアクティブジョブ数 (running に加えて、
// ロックを保持したままの uploading も含む) が上限に達しているユーザーの
// queued ジョブは候補から除外する。1 ユーザーがサンドボックス実行枠を
// 占有する DoS を防ぐ。
// 注意: カウントは相関サブクエリの MVCC スナップショットで行うため、複数
// ワーカーの同時 pick では互いの未コミット running 遷移が見えず、ワーカー
// 横断ではソフトリミットになる (単一ワーカー内では厳密)。
func (r *JobRepository) PickRenderJob(ctx context.Context, workerID string, maxRunningPerUser int) (job.Job, bool, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return job.Job{}, false, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	const pickQ = `
SELECT
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
FROM render_jobs
WHERE type = 'render'
  AND status = 'queued'
  AND next_run_at <= now()
  AND (
    SELECT count(*)
    FROM render_jobs active
    WHERE active.user_id = render_jobs.user_id
      AND active.type = 'render'
      AND active.status IN ('running', 'uploading')
  ) < $1
ORDER BY priority DESC, next_run_at ASC
LIMIT 1
FOR UPDATE SKIP LOCKED
`
	picked, err := scanJob(tx.QueryRowContext(ctx, pickQ, maxRunningPerUser))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, false, nil
		}
		return job.Job{}, false, fmt.Errorf("pick render job: %w", err)
	}

	// started_at = now() を書き込むため、前の試行で残った finished_at を
	// クリアしないと CHECK 制約 (finished_at >= started_at) に違反する。
	// 併せて前回の失敗情報もリセットし、新しい試行であることを明示する。
	const updateQ = `
UPDATE render_jobs
SET status = 'running',
    locked_by = $1,
    locked_at = now(),
    started_at = now(),
    finished_at = NULL,
    error = NULL,
    error_code = NULL,
    updated_at = now()
WHERE id = $2 AND status = 'queued'
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(tx.QueryRowContext(ctx, updateQ, workerID, picked.ID))
	if err != nil {
		return job.Job{}, false, fmt.Errorf("lock render job: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return job.Job{}, false, fmt.Errorf("commit pick: %w", err)
	}
	return out, true, nil
}

// MarkUploading は running → uploading に遷移する。
func (r *JobRepository) MarkUploading(ctx context.Context, id string) error {
	return r.transitionStatus(ctx, id, job.StatusRunning, job.StatusUploading)
}

// MarkDone は uploading → done に遷移する。
func (r *JobRepository) MarkDone(ctx context.Context, id string) error {
	const q = `
UPDATE render_jobs
SET status = 'done', finished_at = now(), updated_at = now()
WHERE id = $1 AND status = 'uploading'
`
	res, err := r.db.ExecContext(ctx, q, id)
	if err != nil {
		return fmt.Errorf("mark done: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("mark done: job %s not in uploading status", id)
	}
	return nil
}

// MarkFailed は running/uploading → failed に遷移する。
func (r *JobRepository) MarkFailed(ctx context.Context, id, errorCode, errorMessage string) error {
	const q = `
UPDATE render_jobs
SET status = 'failed', error_code = $2, error = $3, finished_at = now(), updated_at = now()
WHERE id = $1 AND status IN ('running', 'uploading')
`
	res, err := r.db.ExecContext(ctx, q, id, errorCode, errorMessage)
	if err != nil {
		return fmt.Errorf("mark failed: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("mark failed: job %s not in running/uploading status", id)
	}
	return nil
}

// MarkDLQ は running/uploading → dlq に遷移する（permanent エラー用）。
func (r *JobRepository) MarkDLQ(ctx context.Context, id, errorCode, errorMessage string) error {
	const q = `
UPDATE render_jobs
SET status = 'dlq', error_code = $2, error = $3, finished_at = now(), updated_at = now()
WHERE id = $1 AND status IN ('running', 'uploading')
`
	res, err := r.db.ExecContext(ctx, q, id, errorCode, errorMessage)
	if err != nil {
		return fmt.Errorf("mark dlq: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("mark dlq: job %s not in running/uploading status", id)
	}
	return nil
}

// MarkCancelled は cancel_requested → cancelled に遷移する。
// 0 行更新（既にステータスが移った／IDが存在しない）はエラー扱いし、
// MarkDone/MarkFailed/MarkDLQ と挙動を揃える。
func (r *JobRepository) MarkCancelled(ctx context.Context, id string) error {
	const q = `
UPDATE render_jobs
SET status = 'cancelled', finished_at = now(), updated_at = now()
WHERE id = $1 AND status = 'cancel_requested'
`
	res, err := r.db.ExecContext(ctx, q, id)
	if err != nil {
		return fmt.Errorf("mark cancelled: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("mark cancelled: job %s not in cancel_requested status", id)
	}
	return nil
}

// RefreshLock は locked_at を更新する（stale lock 防止用 heartbeat）。
//
// 0 行更新は「ロックを別 worker に奪われた」「ジョブが既に完了 / DLQ で
// 行が無くなった」といった状態の遷移を意味する。呼び出し側がこれを検知して
// heartbeat ループを停止できるよう、エラーで明示する（Mark系と同じ規約）。
func (r *JobRepository) RefreshLock(ctx context.Context, id, workerID string) error {
	const q = `
UPDATE render_jobs SET locked_at = now(), updated_at = now()
WHERE id = $1 AND locked_by = $2
`
	res, err := r.db.ExecContext(ctx, q, id, workerID)
	if err != nil {
		return fmt.Errorf("refresh lock: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("refresh lock: job %s not held by worker %s", id, workerID)
	}
	return nil
}

// GetJobStatus は指定ジョブの現在のステータスを返す。
func (r *JobRepository) GetJobStatus(ctx context.Context, id string) (job.Status, error) {
	var s string
	err := r.db.QueryRowContext(ctx, `SELECT status FROM render_jobs WHERE id = $1`, id).Scan(&s)
	if err != nil {
		return "", fmt.Errorf("get job status: %w", err)
	}
	return job.Status(s), nil
}

// InsertRenderOutput は render_outputs にレコードを挿入する。
// sha256Hex は成果物 integrity 用の SHA-256 (hex)。空文字は NULL として保存する
// (通常経路では renderworker が必ず算出して渡す)。
func (r *JobRepository) InsertRenderOutput(
	ctx context.Context,
	id, userID, projectID, jobID, kind, objectKey string,
	bytes int64,
	durationMs *int,
	sha256Hex string,
) error {
	const q = `
INSERT INTO render_outputs (id, user_id, project_id, job_id, kind, object_key, bytes, duration_ms, sha256)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
`
	_, err := r.db.ExecContext(ctx, q, id, userID, projectID, jobID, kind, objectKey, bytes, durationMs, nullIfEmpty(sha256Hex))
	if err != nil {
		return fmt.Errorf("insert render output: %w", err)
	}
	return nil
}

func (r *JobRepository) transitionStatus(ctx context.Context, id string, from, to job.Status) error {
	if err := job.ValidateTransition(from, to); err != nil {
		return err
	}
	const q = `UPDATE render_jobs SET status = $3, updated_at = now() WHERE id = $1 AND status = $2`
	res, err := r.db.ExecContext(ctx, q, id, from, to)
	if err != nil {
		return fmt.Errorf("transition %s→%s: %w", from, to, err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("transition %s→%s: job %s not in expected status", from, to, id)
	}
	return nil
}

// staleLockHeartbeatMaxConsecutiveFailures は連続失敗で警告を昇格させる閾値。
// 単発の transient な失敗はネットワーク瞬断などで起こりうるためログ抑制し、
// 一定回数を超えたら ERROR で出して運用者の注意を引く。
const staleLockHeartbeatMaxConsecutiveFailures = 3

// StaleLockHeartbeat は長時間処理中にロックを更新するタイマーを起動する。
// 返された cancel を呼ぶとタイマーが停止する。
func (r *JobRepository) StaleLockHeartbeat(
	ctx context.Context,
	id, workerID string,
	interval time.Duration,
) (cancel func()) {
	ctx, cancelFn := context.WithCancel(ctx)
	go func() {
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		consecutiveFailures := 0
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if err := r.RefreshLock(ctx, id, workerID); err != nil {
					consecutiveFailures++
					if consecutiveFailures >= staleLockHeartbeatMaxConsecutiveFailures {
						slog.Default().Error("stale lock heartbeat persistently failing",
							"job_id", id, "worker_id", workerID,
							"consecutive_failures", consecutiveFailures, "error", err)
					}
				} else {
					consecutiveFailures = 0
				}
			}
		}
	}()
	return cancelFn
}
