-- Down migration: 00028_audit_usage_preserve_on_user_delete
-- Rolls back: usage_events / audit_logs の user_id FK を
--             ON DELETE SET NULL → ON DELETE CASCADE に戻し、
--             user_id を NOT NULL に戻す（00010 の元定義へ復元）。
--
-- !!! 破壊的操作の警告 !!!
--   この down は user_id を NOT NULL に戻す。00028 適用後に
--   ユーザー退会で user_id = NULL となった「孤児レコード」が残っている場合、
--   NOT NULL 制約の再付与は失敗する。
--   その場合は事前に NULL レコードを退避・削除する必要がある（下記 ROLLBACK 前提）。
--   退会ユーザーの監査ログ/課金イベントを失う可能性があるため、
--   実行前に必ずバックアップを取得すること。

BEGIN;

-- ライブ書き込みとの競合を防ぐ: 孤児チェック後・NOT NULL 復元前に新たな
-- user_id = NULL 行が挿入されると復元が失敗するため、対象テーブルを
-- ACCESS EXCLUSIVE でロックしてから検査・変更する。
LOCK TABLE usage_events, audit_logs IN ACCESS EXCLUSIVE MODE;

-- 0. 前提チェック: NULL の user_id が残っていると NOT NULL 復元に失敗する。
--    ここで明示的に検出して中断する（暗黙の失敗を避ける）。
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM usage_events WHERE user_id IS NULL) THEN
    RAISE EXCEPTION 'rollback aborted: usage_events に user_id IS NULL の孤児レコードが存在する。先に退避/削除すること';
  END IF;
  IF EXISTS (SELECT 1 FROM audit_logs WHERE user_id IS NULL) THEN
    RAISE EXCEPTION 'rollback aborted: audit_logs に user_id IS NULL の孤児レコードが存在する。先に退避/削除すること';
  END IF;
END $$;

-- =============================================================================
-- usage_events: ON DELETE CASCADE / NOT NULL に復元
-- =============================================================================

ALTER TABLE usage_events
  DROP CONSTRAINT usage_events_user_id_fkey;

ALTER TABLE usage_events
  ADD CONSTRAINT usage_events_user_id_fkey
    FOREIGN KEY (user_id)
    REFERENCES auth.users(id)
    ON DELETE CASCADE;

ALTER TABLE usage_events
  ALTER COLUMN user_id SET NOT NULL;

-- =============================================================================
-- audit_logs: ON DELETE CASCADE / NOT NULL に復元
-- =============================================================================

ALTER TABLE audit_logs
  DROP CONSTRAINT audit_logs_user_id_fkey;

ALTER TABLE audit_logs
  ADD CONSTRAINT audit_logs_user_id_fkey
    FOREIGN KEY (user_id)
    REFERENCES auth.users(id)
    ON DELETE CASCADE;

ALTER TABLE audit_logs
  ALTER COLUMN user_id SET NOT NULL;

COMMIT;
