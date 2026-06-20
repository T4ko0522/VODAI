-- Migration: 00032_usage_summary_function
-- Description: usage_events を DB 側で type 別に集計する RPC を追加する。
--              これまで Next.js が生行を全件 fetch して number で合計していたため
--              (1) bigint (storage_bytes / egress_bytes) が number でオーバーフロー、
--              (2) 最大 365 日分の生行取得がスケールしない、という二点の問題があった。
--              本関数は SUM を text で返し (bigint 安全)、SECURITY INVOKER で
--              呼び出しユーザーの権限のまま実行するため RLS (`user_id = auth.uid()`)
--              がそのまま効く。集計期間は実行時刻基準の「過去 p_days×24 時間」。
-- Reference: 観測性クラスタ T-16b Codex レビュー指摘 (bigint overflow / full fetch)

CREATE OR REPLACE FUNCTION public.usage_summary(p_days int)
RETURNS TABLE (type usage_type, total text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT type, SUM(amount)::text AS total
  FROM usage_events
  WHERE user_id = auth.uid()
    AND created_at >= now() - make_interval(days => p_days)
  GROUP BY type;
$$;

COMMENT ON FUNCTION public.usage_summary(int) IS
  'Sum usage_events.amount per type for the calling user over the last p_days*24h. '
  'SECURITY INVOKER so RLS applies; total is text to stay bigint-safe.';

-- RPC を authenticated ロールから呼べるようにする (RLS は引き続き行レベルで効く)。
GRANT EXECUTE ON FUNCTION public.usage_summary(int) TO authenticated;
