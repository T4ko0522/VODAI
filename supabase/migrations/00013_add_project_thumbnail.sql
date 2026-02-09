-- Migration: 00013_add_project_thumbnail
-- Description: Add thumbnail_object_key to projects

-- =============================================================================
-- TABLE: projects
-- =============================================================================

ALTER TABLE projects
  ADD COLUMN thumbnail_object_key text NULL;

COMMENT ON COLUMN projects.thumbnail_object_key IS 'MinIO object key for project thumbnail';
