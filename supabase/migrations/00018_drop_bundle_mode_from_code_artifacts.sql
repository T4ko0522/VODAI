-- Migration: 00018_drop_bundle_mode_from_code_artifacts
-- Description: Remove bundle compatibility columns and enforce files+manifest only

-- =============================================================================
-- TABLE UPDATE: code_artifacts
-- =============================================================================

ALTER TABLE code_artifacts
  DROP CONSTRAINT IF EXISTS code_artifacts_storage_keys_check;

ALTER TABLE code_artifacts
  DROP CONSTRAINT IF EXISTS code_artifacts_storage_mode_check;

DROP INDEX IF EXISTS code_artifacts_storage_mode_idx;

ALTER TABLE code_artifacts
  DROP COLUMN IF EXISTS storage_mode,
  DROP COLUMN IF EXISTS object_key_bundle;

-- Enforce files + manifest mode only
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'code_artifacts_files_keys_required_check'
      AND conrelid = 'code_artifacts'::regclass
  ) THEN
    ALTER TABLE code_artifacts
      ADD CONSTRAINT code_artifacts_files_keys_required_check
      CHECK (object_key_prefix IS NOT NULL AND object_key_manifest IS NOT NULL) NOT VALID;
  END IF;
END
$$;

COMMENT ON COLUMN code_artifacts.object_key_prefix IS
  'MinIO prefix for per-file artifacts: artifacts/{userId}/{projectId}/{artifactId}/files/';
COMMENT ON COLUMN code_artifacts.object_key_manifest IS
  'MinIO key for manifest.json describing file paths and object keys';

