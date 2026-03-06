-- Migration: 00020_drop_assets_subtitle_segments_edit_plans
-- Description: Drop assets, subtitle_segments, edit_plans, transcripts tables and related objects.
--   - assets: メタデータは MinIO オブジェクト管理で代替。DB での二重管理を解消。
--   - subtitle_segments: Whisper 出力は MinIO に JSON として保存。DB 行管理は不要。
--   - edit_plans: 編集状態は workspace-store (Zustand + IndexedDB) で管理。DB スナップショット不要。
--   - transcripts: メタ情報含め MinIO の JSON に統合。DB テーブル不要。

-- =============================================================================
-- 1. DROP subtitle_segments (depends on: transcripts, assets)
-- =============================================================================

DROP TABLE IF EXISTS subtitle_segments CASCADE;

-- =============================================================================
-- 2. DROP edit_plans (depends on: code_artifacts)
-- =============================================================================

DROP TABLE IF EXISTS edit_plans CASCADE;

-- =============================================================================
-- 3. DROP transcripts (メタ情報含め MinIO JSON に統合)
-- =============================================================================

DROP TABLE IF EXISTS transcripts CASCADE;

-- =============================================================================
-- 4. Remove projects.source_asset_id FK and column
-- =============================================================================

ALTER TABLE projects DROP CONSTRAINT IF EXISTS projects_source_asset_fk;
ALTER TABLE projects DROP COLUMN IF EXISTS source_asset_id;

-- =============================================================================
-- 5. DROP assets table
-- =============================================================================

DROP TABLE IF EXISTS assets CASCADE;

-- =============================================================================
-- 6. DROP unused ENUM types
-- =============================================================================

DROP TYPE IF EXISTS asset_type;
DROP TYPE IF EXISTS asset_status;
DROP TYPE IF EXISTS transcript_format;
