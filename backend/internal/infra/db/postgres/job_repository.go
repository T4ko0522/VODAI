package postgres

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
)

var (
	ErrNotFound           = errors.New("job not found")
	ErrJobNotRetryable    = errors.New("job is not retryable")
	ErrRetryLimitExceeded = errors.New("retry limit exceeded")
)

type JobRepository struct {
	db *sql.DB
}

type CreateJobParams struct {
	UserID      string
	ProjectID   string
	Type        job.Type
	Status      job.Status
	Priority    int
	MaxAttempts int
	Input       json.RawMessage
	// next_run_at は DB の DEFAULT now() に任せる。Go 側クロックと
	// created_at (= PG の now()) を比較すると render_jobs_next_run_at_check
	// に µs 単位で引っかかるため、同一トランザクションの now() に統一する。
}

type RetryJobResult struct {
	Job       job.Job
	NextRunAt time.Time
}

func NewJobRepository(db *sql.DB) *JobRepository {
	return &JobRepository{db: db}
}

func (r *JobRepository) CreateJob(ctx context.Context, p CreateJobParams) (job.Job, error) {
	const q = `
INSERT INTO render_jobs (
  user_id, project_id, type, status, priority, max_attempts, input
)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(r.db.QueryRowContext(
		ctx,
		q,
		p.UserID,
		p.ProjectID,
		p.Type,
		p.Status,
		p.Priority,
		p.MaxAttempts,
		p.Input,
	))
	if err != nil {
		return job.Job{}, fmt.Errorf("create job: %w", err)
	}
	return out, nil
}

func (r *JobRepository) GetJob(ctx context.Context, id string) (job.Job, error) {
	const q = `
SELECT
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
FROM render_jobs
WHERE id = $1
`
	out, err := scanJob(r.db.QueryRowContext(ctx, q, id))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("get job: %w", err)
	}
	return out, nil
}

func (r *JobRepository) UpdateStatus(
	ctx context.Context,
	id string,
	from job.Status,
	to job.Status,
	errorCode *string,
	errorMessage *string,
) (job.Job, error) {
	if err := job.ValidateTransition(from, to); err != nil {
		return job.Job{}, err
	}

	const q = `
UPDATE render_jobs
SET status = $3, error_code = $4, error = $5, updated_at = now()
WHERE id = $1 AND status = $2
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(r.db.QueryRowContext(ctx, q, id, from, to, errorCode, errorMessage))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("update status: %w", err)
	}
	return out, nil
}

// RetryJob folds the owner constraint into the SELECT FOR UPDATE so
// authorization, status / attempt-budget validation, and the status-transition
// UPDATE all run inside a single row-locked transaction. This eliminates the
// GetJob → UPDATE TOCTOU window that the prior 2-step implementation had,
// matching the atomicity guarantee that CancelJob already provides.
//
// Pass ownerID=nil to bypass the owner check for service-token traffic.
// Non-owner callers receive ErrNotFound (indistinguishable from a missing row
// by design).
func (r *JobRepository) RetryJob(
	ctx context.Context,
	id string,
	now time.Time,
	errorCode *string,
	errorMessage *string,
	ownerID *string,
) (RetryJobResult, error) {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return RetryJobResult{}, fmt.Errorf("begin retry tx: %w", err)
	}
	// Rollback after a successful Commit is documented as a no-op; we
	// rely on that to keep the happy-path code linear.
	defer func() { _ = tx.Rollback() }()

	const selQ = `
SELECT
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
FROM render_jobs
WHERE id = $1
  AND ($2::uuid IS NULL OR user_id = $2::uuid)
FOR UPDATE
`
	current, err := scanJob(tx.QueryRowContext(ctx, selQ, id, ownerID))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return RetryJobResult{}, ErrNotFound
		}
		return RetryJobResult{}, fmt.Errorf("retry select: %w", err)
	}

	if !job.CanTransition(current.Status, job.StatusQueued) {
		return RetryJobResult{}, fmt.Errorf("%w from status=%s", ErrJobNotRetryable, current.Status)
	}
	newAttempt := current.Attempt + 1
	if newAttempt > current.MaxAttempts {
		return RetryJobResult{}, fmt.Errorf("%w: attempt=%d max_attempts=%d", ErrRetryLimitExceeded, newAttempt, current.MaxAttempts)
	}
	next := job.ComputeNextRunAt(now, current.Attempt)

	const updQ = `
UPDATE render_jobs
SET status = $2, attempt = $3, next_run_at = $4, error_code = $5, error = $6, updated_at = now()
WHERE id = $1
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(tx.QueryRowContext(
		ctx,
		updQ,
		id,
		job.StatusQueued,
		newAttempt,
		next,
		errorCode,
		errorMessage,
	))
	if err != nil {
		return RetryJobResult{}, fmt.Errorf("retry update: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return RetryJobResult{}, fmt.Errorf("commit retry: %w", err)
	}

	return RetryJobResult{
		Job:       out,
		NextRunAt: next,
	}, nil
}

// RequeueRunningJob releases a failed running attempt back to queued without
// incrementing attempt. ClaimQueuedJob increments attempt when the retry is
// actually dispatched, so this preserves the max_attempts budget.
func (r *JobRepository) RequeueRunningJob(
	ctx context.Context,
	id string,
	attempt int,
	now time.Time,
	errorCode string,
	errorMessage string,
) (RetryJobResult, error) {
	next := job.ComputeNextRunAt(now, attempt)
	const q = `
UPDATE render_jobs
SET status = 'queued',
    locked_by = NULL,
    locked_at = NULL,
    started_at = NULL,
    finished_at = NULL,
    error_code = $3,
    error = $4,
    next_run_at = $5,
    updated_at = now()
WHERE id = $1
  AND status = 'running'
  AND attempt = $2
  AND attempt < max_attempts
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(r.db.QueryRowContext(
		ctx,
		q,
		id,
		attempt,
		errorCode,
		errorMessage,
		next,
	))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return RetryJobResult{}, ErrNotFound
		}
		return RetryJobResult{}, fmt.Errorf("requeue running job: %w", err)
	}
	return RetryJobResult{
		Job:       out,
		NextRunAt: next,
	}, nil
}

// CancelJob folds the owner constraint into the UPDATE; non-owner callers
// receive ErrNotFound. Pass ownerID=nil to bypass for service-token traffic.
func (r *JobRepository) CancelJob(ctx context.Context, id string, ownerID *string) (job.Job, error) {
	const q = `
UPDATE render_jobs
SET status = $2, updated_at = now()
WHERE id = $1
  AND status IN ('queued', 'running')
  AND ($3::uuid IS NULL OR user_id = $3::uuid)
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(r.db.QueryRowContext(ctx, q, id, job.StatusCancelRequested, ownerID))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("cancel job: %w", err)
	}
	return out, nil
}

func (r *JobRepository) FindStaleRunningJobs(
	ctx context.Context,
	ttl time.Duration,
	limit int,
) ([]job.Job, error) {
	if limit <= 0 {
		limit = 100
	}

	const q = `
SELECT
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
FROM render_jobs
WHERE status = 'running' AND locked_at IS NOT NULL AND locked_at < (now() - ($1 * interval '1 second'))
ORDER BY locked_at ASC
LIMIT $2
`
	rows, err := r.db.QueryContext(ctx, q, int64(ttl.Seconds()), limit)
	if err != nil {
		return nil, fmt.Errorf("find stale running jobs: %w", err)
	}
	defer rows.Close()

	out := make([]job.Job, 0)
	for rows.Next() {
		j, err := scanJob(rows)
		if err != nil {
			return nil, fmt.Errorf("scan stale running jobs: %w", err)
		}
		out = append(out, j)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate stale running jobs: %w", err)
	}
	return out, nil
}

func (r *JobRepository) ResolveStaleJob(
	ctx context.Context,
	id string,
	now time.Time,
	errorCode string,
	errorMessage string,
) (job.Job, error) {
	// SELECT FOR UPDATE で行ロックを取得し、attempt 計算と UPDATE を 1
	// トランザクションに閉じる。並行 reconciler がいても他方は待ち、
	// commit 後に同じ行を再ロードすれば status != running で弾かれる。
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return job.Job{}, fmt.Errorf("begin tx for resolve stale: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	const selectQ = `
SELECT
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
FROM render_jobs
WHERE id = $1
FOR UPDATE
`
	current, err := scanJob(tx.QueryRowContext(ctx, selectQ, id))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("select stale job for update: %w", err)
	}
	if current.Status != job.StatusRunning {
		return job.Job{}, fmt.Errorf("stale recovery requires running status, got=%s", current.Status)
	}

	// Stale recovery writes back attempt = newAttempt, so a follow-up manual
	// RetryJob would see current.Attempt == newAttempt and reject as
	// (newAttempt+1) > MaxAttempts. Sending the row to DLQ at newAttempt ==
	// MaxAttempts therefore prevents a non-recoverable failed state from
	// remaining in the queue.
	newAttempt := current.Attempt + 1
	nextStatus := job.StatusFailed
	if newAttempt >= current.MaxAttempts {
		nextStatus = job.StatusDLQ
	}

	var nextRunAt time.Time
	if nextStatus == job.StatusFailed {
		nextRunAt = job.ComputeNextRunAt(now, current.Attempt)
	} else {
		nextRunAt = now
	}

	const updateQ = `
UPDATE render_jobs
SET status = $2, attempt = $3, error_code = $4, error = $5, next_run_at = $6, updated_at = now()
WHERE id = $1 AND status = 'running'
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(tx.QueryRowContext(
		ctx,
		updateQ,
		id,
		nextStatus,
		newAttempt,
		errorCode,
		errorMessage,
		nextRunAt,
	))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("resolve stale job: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return job.Job{}, fmt.Errorf("commit resolve stale: %w", err)
	}
	return out, nil
}

// RefreshLocks bumps locked_at for the given job IDs that are still
// running and held by this worker. Returns the IDs that were actually
// refreshed; any ID in the input that is missing from the result is no
// longer ours (cancelled, completed, taken by stale-lock recovery, etc.)
// and the caller should drop it from its in-flight tracker.
//
// This is the lease/heartbeat counterpart of ClaimQueuedJob: while the
// Python worker processes a dispatched job, Go must keep refreshing the
// lock so the stale-lock reconciler does not mistake a healthy long-running
// analyze job for an abandoned one.
func (r *JobRepository) RefreshLocks(
	ctx context.Context,
	ids []string,
	workerID string,
	now time.Time,
) ([]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}

	placeholders := make([]string, len(ids))
	args := make([]any, 0, len(ids)+2)
	args = append(args, now, workerID)
	for i, id := range ids {
		placeholders[i] = fmt.Sprintf("$%d", i+3)
		args = append(args, id)
	}

	q := fmt.Sprintf(`
UPDATE render_jobs
SET locked_at = $1, updated_at = now()
WHERE locked_by = $2 AND status = 'running' AND id IN (%s)
RETURNING id
`, strings.Join(placeholders, ","))

	rows, err := r.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, fmt.Errorf("refresh locks: %w", err)
	}
	defer rows.Close()

	out := make([]string, 0, len(ids))
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, fmt.Errorf("scan refreshed id: %w", err)
		}
		out = append(out, id)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate refreshed ids: %w", err)
	}
	return out, nil
}

// ReleaseClaim reverts a job that this worker just claimed back to queued.
// Used as a compensation when dispatch (e.g. Redis LPUSH) fails after the
// row has already transitioned to running, so the job is not stranded
// in running until the stale-lock reconciler eventually catches it.
//
// The locked_by guard makes the operation safe across multiple workers:
// only a row that is still held by the same workerID will be released.
// attempt is decremented to undo the ClaimQueuedJob increment so that
// retry budgets are not consumed by transient dispatch failures.
func (r *JobRepository) ReleaseClaim(
	ctx context.Context,
	id string,
	workerID string,
	now time.Time,
) (job.Job, error) {
	const q = `
UPDATE render_jobs
SET status = 'queued',
    locked_by = NULL,
    locked_at = NULL,
    started_at = NULL,
    attempt = GREATEST(attempt - 1, 0),
    next_run_at = $3,
    updated_at = now()
WHERE id = $1 AND status = 'running' AND locked_by = $2
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(r.db.QueryRowContext(ctx, q, id, workerID, now))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("release claim: %w", err)
	}
	return out, nil
}

// ClaimQueuedJob atomically picks one queued job of the given type,
// transitions it to running, and sets the lock fields.
// Returns ErrNotFound if no queued job is available.
func (r *JobRepository) ClaimQueuedJob(
	ctx context.Context,
	jobType job.Type,
	workerID string,
	now time.Time,
) (job.Job, error) {
	const q = `
UPDATE render_jobs
SET status = 'running', locked_by = $2, locked_at = $3, started_at = $3, attempt = attempt + 1, updated_at = now()
WHERE id = (
  SELECT id FROM render_jobs
  WHERE type = $1 AND status = 'queued' AND next_run_at <= $3
  ORDER BY priority DESC, created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED
)
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(r.db.QueryRowContext(ctx, q, jobType, workerID, now))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("claim queued job: %w", err)
	}
	return out, nil
}

// CompleteJob marks a running job as done and clears the lock.
// The attempt argument is matched against the row to prevent a delayed
// result from a previous attempt from completing a newly-retried job.
// Returns ErrNotFound when the row no longer matches (status changed,
// job removed, or attempt mismatch).
func (r *JobRepository) CompleteJob(ctx context.Context, id string, attempt int, now time.Time) (job.Job, error) {
	const q = `
UPDATE render_jobs
SET status = 'done', finished_at = $2, locked_by = NULL, locked_at = NULL, updated_at = now()
WHERE id = $1 AND status = 'running' AND attempt = $3
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(r.db.QueryRowContext(ctx, q, id, now, attempt))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("complete job: %w", err)
	}
	return out, nil
}

// FailJob marks a running job as failed with error details and clears the lock.
// The attempt argument is matched against the row to prevent a delayed
// result from a previous attempt from failing a newly-retried job.
// Returns ErrNotFound when the row no longer matches (status changed,
// job removed, or attempt mismatch).
func (r *JobRepository) FailJob(
	ctx context.Context,
	id string,
	attempt int,
	now time.Time,
	errorCode string,
	errorMessage string,
) (job.Job, error) {
	const q = `
UPDATE render_jobs
SET status = 'failed', finished_at = $2, error_code = $3, error = $4, locked_by = NULL, locked_at = NULL, updated_at = now()
WHERE id = $1 AND status = 'running' AND attempt = $5
RETURNING
  id, user_id, project_id, type, status, priority, attempt, max_attempts, input,
  locked_by, locked_at, started_at, finished_at, error, error_code, next_run_at,
  created_at, updated_at
`
	out, err := scanJob(r.db.QueryRowContext(ctx, q, id, now, errorCode, errorMessage, attempt))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return job.Job{}, ErrNotFound
		}
		return job.Job{}, fmt.Errorf("fail job: %w", err)
	}
	return out, nil
}

func (r *JobRepository) QueueDepthByType(ctx context.Context) (map[job.Type]int64, error) {
	const q = `
SELECT type, COUNT(*)
FROM render_jobs
WHERE status = 'queued'
GROUP BY type
`
	rows, err := r.db.QueryContext(ctx, q)
	if err != nil {
		return nil, fmt.Errorf("queue depth by type: %w", err)
	}
	defer rows.Close()

	out := make(map[job.Type]int64)
	for rows.Next() {
		var t job.Type
		var c int64
		if err := rows.Scan(&t, &c); err != nil {
			return nil, fmt.Errorf("scan queue depth by type: %w", err)
		}
		out[t] = c
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate queue depth by type: %w", err)
	}
	return out, nil
}

func (r *JobRepository) DLQCountByType(ctx context.Context) (map[job.Type]int64, error) {
	const q = `
SELECT type, COUNT(*)
FROM render_jobs
WHERE status = 'dlq'
GROUP BY type
`
	rows, err := r.db.QueryContext(ctx, q)
	if err != nil {
		return nil, fmt.Errorf("dlq count by type: %w", err)
	}
	defer rows.Close()

	out := make(map[job.Type]int64)
	for rows.Next() {
		var t job.Type
		var c int64
		if err := rows.Scan(&t, &c); err != nil {
			return nil, fmt.Errorf("scan dlq count by type: %w", err)
		}
		out[t] = c
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate dlq count by type: %w", err)
	}
	return out, nil
}

func (r *JobRepository) RecentFailureRate(
	ctx context.Context,
	since time.Duration,
) (float64, error) {
	const q = `
SELECT
  COUNT(*) FILTER (WHERE status = 'failed')::float8 AS failed_count,
  COUNT(*)::float8 AS total_count
FROM render_jobs
WHERE updated_at >= (now() - ($1 * interval '1 second'))
`
	var failedCount float64
	var totalCount float64
	if err := r.db.QueryRowContext(ctx, q, int64(since.Seconds())).Scan(&failedCount, &totalCount); err != nil {
		return 0, fmt.Errorf("recent failure rate: %w", err)
	}
	if totalCount == 0 {
		return 0, nil
	}
	return failedCount / totalCount, nil
}

type scanner interface {
	Scan(dest ...any) error
}

func scanJob(s scanner) (job.Job, error) {
	var out job.Job
	var jobType string
	var status string
	if err := s.Scan(
		&out.ID,
		&out.UserID,
		&out.ProjectID,
		&jobType,
		&status,
		&out.Priority,
		&out.Attempt,
		&out.MaxAttempts,
		&out.Input,
		&out.LockedBy,
		&out.LockedAt,
		&out.StartedAt,
		&out.FinishedAt,
		&out.Error,
		&out.ErrorCode,
		&out.NextRunAt,
		&out.CreatedAt,
		&out.UpdatedAt,
	); err != nil {
		return job.Job{}, err
	}
	out.Type = job.Type(jobType)
	out.Status = job.Status(status)
	return out, nil
}
