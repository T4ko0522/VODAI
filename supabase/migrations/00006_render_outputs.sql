-- Migration: 00006_render_outputs
-- Description: Create render_outputs table (generated artifacts from render jobs)

-- =============================================================================
-- TABLE: render_outputs
-- =============================================================================

CREATE TABLE render_outputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES render_jobs(id) ON DELETE CASCADE,
  kind output_kind NOT NULL,
  object_key text NOT NULL,
  bytes bigint NOT NULL,
  duration_ms int NULL,
  created_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT render_outputs_bytes_check CHECK (bytes >= 0),
  CONSTRAINT render_outputs_duration_check CHECK (duration_ms IS NULL OR duration_ms >= 0)
);

-- Comments
COMMENT ON TABLE render_outputs IS 'Output artifacts from render jobs stored in MinIO';
COMMENT ON COLUMN render_outputs.kind IS 'Type of output: mp4, thumbnail, logs';
COMMENT ON COLUMN render_outputs.object_key IS 'MinIO key: renders/{userId}/{projectId}/{jobId}/output.*';
COMMENT ON COLUMN render_outputs.duration_ms IS 'Duration in milliseconds (for video outputs)';

-- =============================================================================
-- INDEXES
-- =============================================================================

-- RLS optimization
CREATE INDEX render_outputs_user_id_idx ON render_outputs (user_id);

-- Job outputs
CREATE INDEX render_outputs_job_id_idx ON render_outputs (job_id);

-- Project outputs ordered by creation
CREATE INDEX render_outputs_project_created_idx ON render_outputs (project_id, created_at DESC);

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

ALTER TABLE render_outputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE render_outputs FORCE ROW LEVEL SECURITY;

-- Note: Workers use service role to bypass RLS for INSERT
CREATE POLICY render_outputs_select ON render_outputs
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY render_outputs_insert ON render_outputs
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY render_outputs_update ON render_outputs
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY render_outputs_delete ON render_outputs
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
