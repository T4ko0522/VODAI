-- Migration: 00003_projects
-- Description: Create projects table (video editing projects)

-- =============================================================================
-- TABLE: projects
-- =============================================================================

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  status project_status NOT NULL DEFAULT 'active',
  source_asset_id uuid NULL, -- FK added after assets table is created
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL,

  -- Constraints
  CONSTRAINT projects_deleted_at_check CHECK (deleted_at IS NULL OR deleted_at > created_at)
);

-- Comments
COMMENT ON TABLE projects IS 'Video editing projects';
COMMENT ON COLUMN projects.source_asset_id IS 'Primary asset for the project (FK added later)';
COMMENT ON COLUMN projects.deleted_at IS 'Soft delete timestamp';

-- =============================================================================
-- INDEXES
-- =============================================================================

-- RLS optimization
CREATE INDEX projects_user_id_idx ON projects (user_id);

-- User's projects ordered by creation
CREATE INDEX projects_user_created_idx ON projects (user_id, created_at DESC);

-- User's projects by status
CREATE INDEX projects_user_status_idx ON projects (user_id, status);

-- Active records only (partial index for soft delete)
CREATE INDEX projects_active_idx ON projects (user_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- =============================================================================
-- TRIGGERS
-- =============================================================================

CREATE TRIGGER projects_updated_at
  BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;

CREATE POLICY projects_select ON projects
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY projects_insert ON projects
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY projects_update ON projects
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY projects_delete ON projects
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
