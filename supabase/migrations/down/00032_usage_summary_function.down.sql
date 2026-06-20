-- Down migration: 00032_usage_summary_function
-- Description: usage_summary RPC を撤去する。GRANT は関数 DROP で連動して消える。

DROP FUNCTION IF EXISTS public.usage_summary(int);
