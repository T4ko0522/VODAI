-- Migration: 00004_assets
-- Description: Create assets table (video/audio/image materials)

-- =============================================================================
-- TABLE: assets
-- =============================================================================

CREATE TABLE assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type asset_type NOT NULL,
  status asset_status NOT NULL DEFAULT 'uploaded',
  filename text,
  content_type text,
  bytes bigint,
  duration_ms int NULL,
  width int NULL,
  height int NULL,
  object_key_original text NOT NULL,
  object_key_proxy text NULL,
  checksum text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz NULL,

  -- Constraints
  CONSTRAINT assets_bytes_check CHECK (bytes IS NULL OR bytes >= 0),
  CONSTRAINT assets_duration_check CHECK (duration_ms IS NULL OR duration_ms >= 0),
  CONSTRAINT assets_width_check CHECK (width IS NULL OR width > 0),
  CONSTRAINT assets_height_check CHECK (height IS NULL OR height > 0),
  CONSTRAINT assets_deleted_at_check CHECK (deleted_at IS NULL OR deleted_at > created_at)
);

-- Comments
COMMENT ON TABLE assets IS 'Media assets (video, audio, image) stored in MinIO';
COMMENT ON COLUMN assets.object_key_original IS 'MinIO key: raw/{userId}/{projectId}/{assetId}/original.*';
COMMENT ON COLUMN assets.object_key_proxy IS 'MinIO key for preview proxy version';
COMMENT ON COLUMN assets.duration_ms IS 'Duration in milliseconds (video/audio only)';
COMMENT ON COLUMN assets.width IS 'Width in pixels (video/image only)';
COMMENT ON COLUMN assets.height IS 'Height in pixels (video/image only)';

-- =============================================================================
-- ADD FK from projects.source_asset_id to assets
-- =============================================================================

ALTER TABLE projects
  ADD CONSTRAINT projects_source_asset_fk
  FOREIGN KEY (source_asset_id) REFERENCES assets(id) ON DELETE SET NULL;

-- =============================================================================
-- INDEXES
-- =============================================================================

-- RLS optimization
CREATE INDEX assets_user_id_idx ON assets (user_id);

-- Project assets ordered by creation
CREATE INDEX assets_project_created_idx ON assets (project_id, created_at DESC);

-- Active records only (partial index for soft delete)
CREATE INDEX assets_active_idx ON assets (project_id, created_at DESC)
  WHERE deleted_at IS NULL;

-- =============================================================================
-- TRIGGERS
-- =============================================================================

CREATE TRIGGER assets_updated_at
  BEFORE UPDATE ON assets
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- =============================================================================
-- ROW LEVEL SECURITY
-- =============================================================================

ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE assets FORCE ROW LEVEL SECURITY;

CREATE POLICY assets_select ON assets
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY assets_insert ON assets
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY assets_update ON assets
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY assets_delete ON assets
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
