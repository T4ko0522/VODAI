-- Migration: 00016_code_artifacts_files_storage
-- Description: Add files + manifest storage model for code_artifacts

-- =============================================================================
-- TABLE UPDATE: code_artifacts
-- =============================================================================

ALTER TABLE code_artifacts
  ADD COLUMN IF NOT EXISTS storage_mode text NOT NULL DEFAULT 'files';

ALTER TABLE code_artifacts
  ADD COLUMN IF NOT EXISTS object_key_prefix text NULL;

ALTER TABLE code_artifacts
  ADD COLUMN IF NOT EXISTS object_key_manifest text NULL;

-- Backward compatibility: existing bundle-based rows are marked as bundle mode
UPDATE code_artifacts
SET storage_mode = 'bundle'
WHERE object_key_bundle IS NOT NULL
  AND storage_mode = 'files';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'code_artifacts_storage_mode_check'
      AND conrelid = 'code_artifacts'::regclass
  ) THEN
    ALTER TABLE code_artifacts
      ADD CONSTRAINT code_artifacts_storage_mode_check
      CHECK (storage_mode IN ('files', 'bundle'));
  END IF;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'code_artifacts_storage_keys_check'
      AND conrelid = 'code_artifacts'::regclass
  ) THEN
    -- NOT VALID keeps existing legacy rows intact while enforcing new writes.
    ALTER TABLE code_artifacts
      ADD CONSTRAINT code_artifacts_storage_keys_check
      CHECK (
        (storage_mode = 'files' AND object_key_prefix IS NOT NULL AND object_key_manifest IS NOT NULL)
        OR
        (storage_mode = 'bundle' AND object_key_bundle IS NOT NULL)
      ) NOT VALID;
  END IF;
END
$$;

COMMENT ON COLUMN code_artifacts.storage_mode IS
  'Storage layout: files (default) or bundle (legacy compatibility)';
COMMENT ON COLUMN code_artifacts.object_key_prefix IS
  'MinIO prefix for per-file artifacts: artifacts/{userId}/{projectId}/{artifactId}/files/';
COMMENT ON COLUMN code_artifacts.object_key_manifest IS
  'MinIO key for manifest.json describing file paths and object keys';
COMMENT ON COLUMN code_artifacts.object_key_bundle IS
  'Legacy bundle storage key (bundle.zip). Prefer files + manifest for new records';

-- =============================================================================
-- INDEXES
-- =============================================================================

CREATE INDEX IF NOT EXISTS code_artifacts_storage_mode_idx
  ON code_artifacts (storage_mode);

CREATE INDEX IF NOT EXISTS code_artifacts_manifest_idx
  ON code_artifacts (object_key_manifest)
  WHERE object_key_manifest IS NOT NULL;

