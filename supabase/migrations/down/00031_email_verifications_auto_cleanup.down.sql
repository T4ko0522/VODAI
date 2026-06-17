-- Down migration: 00031_email_verifications_auto_cleanup
-- Rolls back: 期限切れ email_verifications を削除する pg_cron ジョブを解除する。
--
-- 注意:
--   pg_cron 拡張自体は他のジョブが利用している可能性があるため DROP しない
--   （UP の CREATE EXTENSION IF NOT EXISTS は no-op で残す）。
--   ジョブ解除のみ行う。データ消失はない。
--   巻き戻し後は期限切れトークンの自動削除が止まる。

BEGIN;

-- 1. cron ジョブが存在すれば解除（冪等）
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'cleanup-expired-email-verifications'
  ) THEN
    PERFORM cron.unschedule('cleanup-expired-email-verifications');
  END IF;
END $$;

-- 2. 検証
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'cleanup-expired-email-verifications'
  ) THEN
    RAISE EXCEPTION 'rollback failed: cron job cleanup-expired-email-verifications still exists';
  END IF;
END $$;

COMMIT;
