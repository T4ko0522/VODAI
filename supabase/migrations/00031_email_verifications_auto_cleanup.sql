-- Migration: 00031_email_verifications_auto_cleanup

-- Description: 期限切れ email_verifications レコードを pg_cron で 5 分ごとに
--              自動削除する。00011 の "Auto-cleanup expired tokens" コメントが
--              アウトのまま実装されていなかったのを補う (M-I10)。
--
-- email_verifications.expires_at は OTP 段階では 10 分、completion_token 発行後は
-- 30 分に延長される。期限を過ぎたレコードは何の役にも立たないので削除して
-- インデックス肥大とプライバシーリスクを抑える。

-- pg_cron 拡張を有効化（既に有効なら no-op）。Supabase の standard プロジェクト
-- では pg_cron が cron スキーマにインストール済み。
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- 既存ジョブがあれば一旦解除（migration を冪等にするため）。
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'cleanup-expired-email-verifications'
  ) THEN
    PERFORM cron.unschedule('cleanup-expired-email-verifications');
  END IF;
END;
$$;

SELECT cron.schedule(
  'cleanup-expired-email-verifications',
  '*/5 * * * *',
  $$DELETE FROM public.email_verifications WHERE expires_at < NOW()$$
);
