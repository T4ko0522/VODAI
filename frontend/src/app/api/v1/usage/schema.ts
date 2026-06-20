import { z } from "zod";

// ---------------------------------------------------------------------------
// usage_events 集計の入出力スキーマ。
// migration 00010 の usage_events.type ENUM (llm_tokens / render_seconds /
// storage_bytes / egress_bytes) と一致させる。集計は CRUD/read のみで、
// 状態遷移やジョブ制御は含まない (.claude/rules/nextjs_backend.md)。
//
// 集計は migration 00032 の RPC `usage_summary(p_days)` が DB 側で行う。
// amount は bigint なので合計は number でオーバーフローしうる。RPC は SUM を
// text で返し、DTO の totals も文字列で保持する (UI 整形は usageFormat.ts が
// BigInt 経由で安全に扱う)。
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

/**
 * type 別合計。bigint 安全のため各値は 10 進整数文字列。
 * 0 件でも全 type "0" を返す契約。
 */
const UsageTotalsSchema = z.object({
  llm_tokens: z.string().regex(/^\d+$/, "整数文字列で指定してください"),
  render_seconds: z.string().regex(/^\d+$/, "整数文字列で指定してください"),
  storage_bytes: z.string().regex(/^\d+$/, "整数文字列で指定してください"),
  egress_bytes: z.string().regex(/^\d+$/, "整数文字列で指定してください"),
});

export type UsageTotals = z.infer<typeof UsageTotalsSchema>;

/** 集計 API のレスポンス DTO。DB 生データはそのまま返さない。 */
export const UsageSummaryResponseSchema = z.object({
  window_days: z.number().int().min(1).max(365),
  totals: UsageTotalsSchema,
  generated_at: z.string(),
});

export type UsageSummaryResponse = z.infer<typeof UsageSummaryResponseSchema>;

/** RPC `usage_summary` が返す 1 行 (type ごとの合計を text で持つ)。 */
export const UsageSummaryRowSchema = z.object({
  type: z.enum(USAGE_TYPES),
  total: z.union([z.number(), z.string()]),
});

export type UsageSummaryRow = z.infer<typeof UsageSummaryRowSchema>;

/**
 * RPC 集計済みの行 (type / total) を type 別の合計文字列へマッピングする純粋関数。
 * DB 側で SUM 済みなので Next 側では行を畳み込まず「type → total」の対応付けに徹する。
 * total は text で来るが number で来た場合 (フォールバック) も整数文字列へ正規化する。
 * 解釈不能な値・不正な type は無視し、未出現の type は "0" で埋める (0 件契約)。
 */
export function aggregateTotals(rows: readonly UsageSummaryRow[]): UsageTotals {
  const totals: UsageTotals = {
    llm_tokens: "0",
    render_seconds: "0",
    storage_bytes: "0",
    egress_bytes: "0",
  };

  for (const row of rows) {
    const normalized = normalizeTotal(row.total);
    if (normalized === null) {
      continue;
    }
    totals[row.type] = normalized;
  }

  return totals;
}

/** RPC の total を 10 進非負整数文字列へ正規化する。解釈不能なら null。 */
function normalizeTotal(value: number | string): string | null {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
      return null;
    }
    return String(value);
  }
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  // 先頭ゼロを落として正規化 (BigInt 経由で再文字列化)。
  return BigInt(trimmed).toString();
}
