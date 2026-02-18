-- Migration: 00008_code_artifacts_and_edit_plans
-- Description: Create code_artifacts and edit_plans tables

-- =============================================================================
-- TABLE: code_artifacts
-- =============================================================================

CREATE TABLE code_artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind code_kind NOT NULL,
  format artifact_format NOT NULL,
  title text,
  object_key_bundle text NULL,
  bytes bigint NOT NULL DEFAULT 0,
  etag text NULL,
  sha256 text NULL,
  source text NULL,
  parent_id uuid NULL REFERENCES code_artifacts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),

  -- Constraints
  CONSTRAINT code_artifacts_bytes_check CHECK (bytes >= 0)
);

-- Comments
COMMENT ON TABLE code_artifacts IS 'Remotion React code artifacts (presets, generated, manual)';
COMMENT ON COLUMN code_artifacts.kind IS 'Type: preset, generated, manual';
COMMENT ON COLUMN code_artifacts.format IS 'File format: tsx, json, md, zip';
COMMENT ON COLUMN code_artifacts.object_key_bundle IS 'MinIO key for bundle.zip if stored externally';
COMMENT ON COLUMN code_artifacts.source IS 'Origin: llm:claude, manual, etc.';
COMMENT ON COLUMN code_artifacts.parent_id IS 'Self-reference for version history/diff chain';

-- =============================================================================
-- INDEXES: code_artifacts
-- =============================================================================

-- RLS optimization
CREATE INDEX code_artifacts_user_id_idx ON code_artifacts (user_id);

-- Project artifacts ordered by creation
CREATE INDEX code_artifacts_project_created_idx ON code_artifacts (project_id, created_at DESC);

-- Project artifacts by kind
CREATE INDEX code_artifacts_project_kind_idx ON code_artifacts (project_id, kind);

-- Child artifacts lookup
CREATE INDEX code_artifacts_parent_id_idx ON code_artifacts (parent_id)
  WHERE parent_id IS NOT NULL;

-- =============================================================================
-- TRIGGERS: code_artifacts
-- =============================================================================

CREATE TRIGGER code_artifacts_updated_at
  BEFORE UPDATE ON code_artifacts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY: code_artifacts
-- =============================================================================

ALTER TABLE code_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE code_artifacts FORCE ROW LEVEL SECURITY;

CREATE POLICY code_artifacts_select ON code_artifacts
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY code_artifacts_insert ON code_artifacts
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY code_artifacts_update ON code_artifacts
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY code_artifacts_delete ON code_artifacts
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- =============================================================================
-- TABLE: edit_plans
-- =============================================================================

CREATE TABLE edit_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  active_code_artifact_id uuid NULL REFERENCES code_artifacts(id) ON DELETE SET NULL,
  active_preset_artifact_id uuid NULL REFERENCES code_artifacts(id) ON DELETE SET NULL,
  active_subtitle_srt_key text NULL,
  config jsonb NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Comments
COMMENT ON TABLE edit_plans IS 'Current editing state for projects (one active per project, history preserved)';
COMMENT ON COLUMN edit_plans.active_code_artifact_id IS 'Currently active generated/manual code';
COMMENT ON COLUMN edit_plans.active_preset_artifact_id IS 'Currently active preset code';
COMMENT ON COLUMN edit_plans.active_subtitle_srt_key IS 'MinIO key for active subtitle file';
COMMENT ON COLUMN edit_plans.config IS 'Light config state (subtitle ON/OFF, etc.)';
COMMENT ON COLUMN edit_plans.is_active IS 'Only one active edit_plan per project';

-- =============================================================================
-- UNIQUE CONSTRAINT: edit_plans
-- =============================================================================

-- Partial unique index: only one active edit_plan per project
CREATE UNIQUE INDEX edit_plans_project_active_unique ON edit_plans (project_id)
  WHERE is_active = true;

-- =============================================================================
-- INDEXES: edit_plans
-- =============================================================================

-- RLS optimization
CREATE INDEX edit_plans_user_id_idx ON edit_plans (user_id);

-- Project edit plans by status
CREATE INDEX edit_plans_project_active_idx ON edit_plans (project_id, is_active);

-- Active code artifact lookup
CREATE INDEX edit_plans_active_code_idx ON edit_plans (active_code_artifact_id)
  WHERE active_code_artifact_id IS NOT NULL;

-- Active preset artifact lookup
CREATE INDEX edit_plans_active_preset_idx ON edit_plans (active_preset_artifact_id)
  WHERE active_preset_artifact_id IS NOT NULL;

-- =============================================================================
-- TRIGGERS: edit_plans
-- =============================================================================

CREATE TRIGGER edit_plans_updated_at
  BEFORE UPDATE ON edit_plans
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY: edit_plans
-- =============================================================================

ALTER TABLE edit_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE edit_plans FORCE ROW LEVEL SECURITY;

CREATE POLICY edit_plans_select ON edit_plans
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY edit_plans_insert ON edit_plans
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY edit_plans_update ON edit_plans
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY edit_plans_delete ON edit_plans
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
