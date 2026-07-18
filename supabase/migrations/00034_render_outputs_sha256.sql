-- Migration: 00034_render_outputs_sha256
-- Description: Add sha256 integrity hash column to render_outputs.
--   renderworker computes the SHA-256 of the artifact before uploading to MinIO
--   and stores it here, so consumers can verify download integrity.
--   NULL is allowed only for rows created before this migration.

ALTER TABLE render_outputs ADD COLUMN sha256 text NULL;

COMMENT ON COLUMN render_outputs.sha256 IS
  'SHA-256 hex digest (64 lowercase hex chars) of the artifact, computed by renderworker before upload. NULL only for pre-migration rows.';

-- 形式チェック: 64 桁の小文字 hex のみ許可
ALTER TABLE render_outputs ADD CONSTRAINT render_outputs_sha256_format_check
  CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$');
