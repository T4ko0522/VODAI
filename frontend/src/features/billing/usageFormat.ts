import type { UsageTotals } from "@v1/usage/schema";

/**
 * usage_events の type 別合計値を UI 表示用の文字列に整形する純粋関数群。
 * Container / Presentational の双方から使えるよう副作用を持たない。
 *
 * 合計値は bigint 由来で number ではオーバーフローしうるため、DTO 上は 10 進
 * 整数文字列で受け取る。表示換算は BigInt で行い、最終的な丸めだけ number 化する。
 * tsconfig target=ES2017 のため BigInt リテラル (`1000n`) は使えず、すべて
 * `BigInt(...)` 構築で表現する。
 */

const TEN = BigInt(10);
const HUNDRED = BigInt(100);
const THOUSAND = BigInt(1000);
const MILLION = BigInt(1_000_000);
const SIXTY = BigInt(60);
const MIB = BigInt(1024 * 1024);
const GIB = MIB * BigInt(1024);

/** 整数文字列を BigInt へ。不正値は 0。 */
function toBigInt(value: string): bigint {
  if (!/^\d+$/.test(value)) {
    return BigInt(0);
  }
  return BigInt(value);
}

/** LLM トークンを概数表記 (例: 12,345 → "12.3K", 1,200,000 → "1.2M")。 */
export function formatTokens(tokens: string): string {
  const n = toBigInt(tokens);
  if (n < THOUSAND) {
    return n.toString();
  }
  if (n < MILLION) {
    // K 表記。小数第 1 位までを整数演算で求める。
    const tenths = (n * TEN) / THOUSAND;
    return `${(Number(tenths) / 10).toFixed(1)}K`;
  }
  const tenths = (n * TEN) / MILLION;
  return `${(Number(tenths) / 10).toFixed(1)}M`;
}

/** レンダー秒数を `分:秒` 表記 (例: 90 → "1:30", 3661 → "61:01")。 */
export function formatDuration(seconds: string): string {
  const total = toBigInt(seconds);
  const minutes = total / SIXTY;
  const rest = total % SIXTY;
  return `${minutes.toString()}:${rest.toString().padStart(2, "0")}`;
}

/** バイト数を MB / GB に換算 (1024 進、例: 1572864 → "1.5 MB")。 */
export function formatBytes(bytes: string): string {
  const n = toBigInt(bytes);
  if (n < GIB) {
    // MB 表記、小数第 1 位。
    const tenths = (n * TEN) / MIB;
    return `${(Number(tenths) / 10).toFixed(1)} MB`;
  }
  // GB 表記、小数第 2 位。
  const hundredths = (n * HUNDRED) / GIB;
  return `${(Number(hundredths) / 100).toFixed(2)} GB`;
}

export type UsageMetric = {
  key: keyof UsageTotals
  label: string
  value: string
};

/** 集計結果を表示順に整形済みメトリクス配列へ変換する。 */
export function toUsageMetrics(totals: UsageTotals): UsageMetric[] {
  return [
    { key: "llm_tokens", label: "AI トークン", value: formatTokens(totals.llm_tokens) },
    { key: "render_seconds", label: "レンダリング時間", value: formatDuration(totals.render_seconds) },
    { key: "storage_bytes", label: "ストレージ", value: formatBytes(totals.storage_bytes) },
    { key: "egress_bytes", label: "ダウンロード転送量", value: formatBytes(totals.egress_bytes) },
  ];
}
