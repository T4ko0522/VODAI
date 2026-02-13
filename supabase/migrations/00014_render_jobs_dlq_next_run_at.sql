-- Migration: 00014_render_jobs_dlq_next_run_at
-- Description: Add dlq status and retry scheduling fields to render_jobs

-- =============================================================================
-- ENUM UPDATE: job_status
-- =============================================================================

ALTER TYPE job_status ADD VALUE IF NOT EXISTS 'dlq';

-- =============================================================================
-- TABLE UPDATE: render_jobs
-- =============================================================================

ALTER TABLE render_jobs
  ADD COLUMN IF NOT EXISTS next_run_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE render_jobs
  ADD COLUMN IF NOT EXISTS error_code text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'render_jobs_next_run_at_check'
      AND conrelid = 'render_jobs'::regclass
  ) THEN
    ALTER TABLE render_jobs
      ADD CONSTRAINT render_jobs_next_run_at_check
      CHECK (next_run_at >= created_at);
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'render_jobs_error_code_format_check'
      AND conrelid = 'render_jobs'::regclass
  ) THEN
    ALTER TABLE render_jobs
      ADD CONSTRAINT render_jobs_error_code_format_check
      CHECK (error_code IS NULL OR error_code ~ '^ERR_[A-Z]+_[A-Z_]+$');
  END IF;
END
$$;

COMMENT ON COLUMN render_jobs.next_run_at IS
  'Earliest timestamp when this job is eligible to run/retry';
COMMENT ON COLUMN render_jobs.error_code IS
  'Machine-readable error code (e.g. ERR_TRANSIENT_NETWORK)';

-- =============================================================================
-- INDEX UPDATE
-- =============================================================================

DROP INDEX IF EXISTS render_jobs_queue_idx;

CREATE INDEX IF NOT EXISTS render_jobs_queue_idx
  ON render_jobs (status, priority DESC, next_run_at ASC)
  WHERE status = 'queued';

-- Partial index on 'dlq' is in 00015: new enum value cannot be used in same tx (55P04)
