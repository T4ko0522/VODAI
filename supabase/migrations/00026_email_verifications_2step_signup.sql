-- Migration: 00026_email_verifications_2step_signup
-- Description: 平文パスワード保存をやめ、メール認証→パスワード設定の 2 段階フローへ移行する。
--              - password 列を削除
--              - verified_at: メール OTP 認証完了時刻 (NULL = 未認証)
--              - completion_token: パスワード設定 API へ渡す短期トークン
--              既存レコード（10 分 TTL）は破棄してから列を削除する。

DELETE FROM public.email_verifications;

ALTER TABLE public.email_verifications
  DROP COLUMN password,
  ADD COLUMN verified_at TIMESTAMPTZ,
  ADD COLUMN completion_token TEXT;

CREATE UNIQUE INDEX idx_email_verifications_completion_token
  ON public.email_verifications(completion_token)
  WHERE completion_token IS NOT NULL;
