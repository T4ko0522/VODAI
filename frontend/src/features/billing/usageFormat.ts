import type { UsageTotals } from "@v1/usage/schema";

/**
 * usage_events の type 別合計値を UI 表示用の文字列に整形する純粋関数群。
 * Container / Presentational の双方から使えるよう副作用を持たない。
 */

/** LLM トークンを概数表記 (例: 12,345 → "12.3K", 1,200,000 → "1.2M")。 */
export function formatTokens(tokens: number): string {
  if (tokens < 1000) {
    return String(tokens);
  }
  if (tokens < 1_000_000) {
    return `${(tokens / 1000).toFixed(1)}K`;
  }
  return `${(tokens / 1_000_000).toFixed(1)}M`;
}

/** レンダー秒数を `分:秒` 表記 (例: 90 → "1:30", 3661 → "61:01")。 */
export function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.trunc(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

/** バイト数を MB / GB に換算 (1024 進、例: 1572864 → "1.5 MB")。 */
export function formatBytes(bytes: number): string {
  const safe = Math.max(0, bytes);
  const mb = safe / (1024 * 1024);
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`;
  }
  return `${(mb / 1024).toFixed(2)} GB`;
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
