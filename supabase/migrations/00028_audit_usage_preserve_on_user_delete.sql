-- Migration: 00028_audit_usage_preserve_on_user_delete
-- Description: 監査ログ・課金イベントはユーザー退会後も保持する必要がある
--              （コンプライアンス・課金争議の証跡）。
--              user_id の FK を ON DELETE CASCADE → ON DELETE SET NULL に変更し、
--              user_id を NULL 許容にする。
-- Reference: docs/review/code-review-round2-2026-05-08.md CR-B3

-- =============================================================================
-- usage_events: ON DELETE SET NULL に変更
-- =============================================================================

ALTER TABLE usage_events
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE usage_events
  DROP CONSTRAINT usage_events_user_id_fkey;

ALTER TABLE usage_events
  ADD CONSTRAINT usage_events_user_id_fkey
    FOREIGN KEY (user_id)
    REFERENCES auth.users(id)
    ON DELETE SET NULL;

-- =============================================================================
-- audit_logs: ON DELETE SET NULL に変更
-- =============================================================================

ALTER TABLE audit_logs
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE audit_logs
  DROP CONSTRAINT audit_logs_user_id_fkey;

ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_user_id_fkey
    FOREIGN KEY (user_id)
    REFERENCES auth.users(id)
    ON DELETE SET NULL;

-- 注: 退会後のレコードは user_id = NULL となり、
-- RLS の `user_id = auth.uid()` はマッチしなくなる（孤児レコード化）。
-- 集計・監査は service role でアクセスする。
