-- Migration: 00017_drop_unused_code_artifacts_columns
-- Description: Remove unused columns from code_artifacts and drop unused enum

-- =============================================================================
-- TABLE UPDATE: code_artifacts
-- =============================================================================

ALTER TABLE code_artifacts
  DROP COLUMN IF EXISTS format,
  DROP COLUMN IF EXISTS title,
  DROP COLUMN IF EXISTS etag,
  DROP COLUMN IF EXISTS source;

-- =============================================================================
-- ENUM CLEANUP
-- =============================================================================

DROP TYPE IF EXISTS artifact_format;

