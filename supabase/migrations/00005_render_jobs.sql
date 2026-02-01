-- Migration: 00005_render_jobs
-- Description: Create render_jobs table (export/transcription job management)

-- =============================================================================
-- TABLE: render_jobs
-- =============================================================================

CREATE TABLE render_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type job_type NOT NULL,
  status job_status NOT NULL DEFAULT 'queued',
  priority int NOT NULL DEFAULT 0,
  attempt int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  input jsonb NOT NULL DEFAULT '{}',
  locked_by text NULL,
  locked_at timestamptz NULL,
  started_at timestamptz NULL,
  finished_at timestamptz NULL,
  error text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT render_jobs_attempt_check CHECK (attempt >= 0),
  CONSTRAINT render_jobs_attempt_max_check CHECK (attempt <= max_attempts),
  CONSTRAINT render_jobs_max_attempts_check CHECK (max_attempts > 0),
  CONSTRAINT render_jobs_started_check CHECK (started_at IS NULL OR started_at >= created_at),
  CONSTRAINT render_jobs_finished_check CHECK (
    finished_at IS NULL OR (started_at IS NOT NULL AND finished_at >= started_at)
  )
);

-- Comments
COMMENT ON TABLE render_jobs IS 'Job queue for render, transcribe, plan, codegen tasks';
COMMENT ON COLUMN render_jobs.input IS 'JSON configuration for the job (render settings, target asset, etc.)';
COMMENT ON COLUMN render_jobs.locked_by IS 'Worker ID that claimed this job';
COMMENT ON COLUMN render_jobs.locked_at IS 'Timestamp when job was locked by worker';
COMMENT ON COLUMN render_jobs.attempt IS 'Current attempt number (0-indexed)';

-- =============================================================================
-- INDEXES
-- =============================================================================

-- RLS optimization
CREATE INDEX render_jobs_user_id_idx ON render_jobs (user_id);

-- Queue pickup optimization (partial index for active jobs only)
CREATE INDEX render_jobs_queue_idx ON render_jobs (status, priority DESC, created_at ASC)
  WHERE status IN ('queued', 'running');

-- Project jobs ordered by creation
CREATE INDEX render_jobs_project_created_idx ON render_jobs (project_id, created_at DESC);

-- User jobs by status
CREATE INDEX render_jobs_user_status_idx ON render_jobs (user_id, status);

-- Stale lock detection
CREATE INDEX render_jobs_stale_lock_idx ON render_jobs (locked_at)
  WHERE status = 'running' AND locked_at IS NOT NULL;

-- =============================================================================
-- TRIGGERS
-- =============================================================================

CREATE TRIGGER render_jobs_updated_at
  BEFORE UPDATE ON render_jobs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

ALTER TABLE render_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE render_jobs FORCE ROW LEVEL SECURITY;

-- Note: Workers use service role to bypass RLS
CREATE POLICY render_jobs_select ON render_jobs
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY render_jobs_insert ON render_jobs
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY render_jobs_update ON render_jobs
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY render_jobs_delete ON render_jobs
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
