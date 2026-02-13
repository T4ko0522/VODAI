-- Migration: 00015_render_jobs_dlq_idx
-- Description: Partial index for DLQ jobs (must be separate from 00014: enum value 'dlq' cannot be used in same transaction as ADD VALUE)

CREATE INDEX IF NOT EXISTS render_jobs_dlq_idx
  ON render_jobs (status)
  WHERE status = 'dlq';
