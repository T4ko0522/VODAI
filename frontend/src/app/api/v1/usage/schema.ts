import { z } from "zod";

// ---------------------------------------------------------------------------
// usage_events 集計の入出力スキーマ。
// migration 00010 の usage_events.type ENUM (llm_tokens / render_seconds /
// storage_bytes / egress_bytes) と一致させる。集計は CRUD/read のみで、
// 状態遷移やジョブ制御は含まない (.claude/rules/nextjs_backend.md)。
// ---------------------------------------------------------------------------

export const USAGE_TYPES = [
  "llm_tokens",
  "render_seconds",
  "storage_bytes",
  "egress_bytes",
] as const;

export type UsageType = (typeof USAGE_TYPES)[number];

/** `GET /api/v1/usage/summary?days=30` のクエリ。1..365、既定 30。 */
export const UsageSummaryQuerySchema = z.object({
  days: z.coerce
    .number()
    .int("days は整数で指定してください")
    .min(1, "days は 1 以上で指定してください")
    .max(365, "days は 365 以下で指定してください")
    .optional()
    .default(30),
});

export type UsageSummaryQuery = z.infer<typeof UsageSummaryQuerySchema>;

const UsageTotalsSchema = z.object({
  llm_tokens: z.number().int().nonnegative(),
  render_seconds: z.number().int().nonnegative(),
  storage_bytes: z.number().int().nonnegative(),
  egress_bytes: z.number().int().nonnegative(),
});

export type UsageTotals = z.infer<typeof UsageTotalsSchema>;

/** 集計 API のレスポンス DTO。DB 生データはそのまま返さない。 */
export const UsageSummaryResponseSchema = z.object({
  window_days: z.number().int().min(1).max(365),
  totals: UsageTotalsSchema,
  generated_at: z.string(),
});

export type UsageSummaryResponse = z.infer<typeof UsageSummaryResponseSchema>;

/** usage_events から SELECT する 1 行分 (type / amount のみ)。 */
export const UsageEventRowSchema = z.object({
  type: z.enum(USAGE_TYPES),
  amount: z.union([z.number(), z.string()]),
});

export type UsageEventRow = z.infer<typeof UsageEventRowSchema>;

/**
 * usage_events の行配列を type 別 amount 合計へ畳み込む純粋関数。
 * amount は bigint 由来で number / 数値文字列どちらも来うるため正規化する。
 * 解釈不能な値・不正な type は集計に含めず無視 (0 件でも全 type 0 を返す)。
 */
export function aggregateTotals(rows: readonly UsageEventRow[]): UsageTotals {
  const totals: UsageTotals = {
    llm_tokens: 0,
    render_seconds: 0,
    storage_bytes: 0,
    egress_bytes: 0,
  };

  for (const row of rows) {
    const amount = typeof row.amount === "number" ? row.amount : Number(row.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      continue;
    }
    totals[row.type] += Math.trunc(amount);
  }

  return totals;
}
