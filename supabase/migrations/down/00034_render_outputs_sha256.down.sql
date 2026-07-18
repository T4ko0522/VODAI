-- Down Migration: 00034_render_outputs_sha256

ALTER TABLE render_outputs DROP CONSTRAINT IF EXISTS render_outputs_sha256_format_check;
ALTER TABLE render_outputs DROP COLUMN IF EXISTS sha256;
