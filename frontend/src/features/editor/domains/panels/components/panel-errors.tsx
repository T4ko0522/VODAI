"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { memo } from "react";

export type PanelErrorsProps = {
  buildError?: string | null
  isBuilding?: boolean
  onStopBuild?: () => void
};

/**
 * ビルドエラー等を表示するパネル。
 * タイムラインエリアの「エラー」タブで表示する。
 */
export const PanelErrors = memo(({ buildError, isBuilding = false, onStopBuild }: PanelErrorsProps) => {
  const hasError = Boolean(buildError?.trim());

  return (
    <div className="flex size-full min-h-0 flex-col bg-(--bg-secondary)">
      <div className="flex shrink-0 items-center justify-between border-b border-(--border-default) px-3 py-2">
        <h3 className="text-[11px] font-bold tracking-widest text-(--text-tertiary) uppercase">エラー</h3>
        {isBuilding && (
          <button
            type="button"
            onClick={() => onStopBuild?.()}
            className="rounded-sm border border-red-500/40 px-2 py-1 text-[11px] text-red-300 transition-colors hover:bg-red-500/10"
          >
            緊急停止
          </button>
        )}
      </div>
      <div className="min-h-0 w-full min-w-0 flex-1 overflow-auto p-3">
        {isBuilding && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <Loader2 className="size-3.5 animate-spin" />
            <span>ビルド中です。長時間続く場合は緊急停止してください。</span>
          </div>
        )}
        {!hasError && (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-(--text-tertiary)">
            <AlertCircle className="size-10 opacity-40" />
            <p className="text-sm">エラーはありません</p>
          </div>
        )}
        {hasError && (
          <div className="w-full min-w-0 rounded-lg border border-red-500/30 bg-red-950/20 p-4">
            <p className="mb-2 text-xs font-semibold text-red-400">ビルドエラー</p>
            <pre className="max-w-full font-mono text-xs/relaxed wrap-break-word whitespace-pre-wrap text-red-300">
              {buildError}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
});

PanelErrors.displayName = "PanelErrors";
