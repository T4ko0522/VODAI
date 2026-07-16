"use client";

import type { RemoteSaveState } from "../../workspace/state/workspace-store";
import { AlertTriangle, Loader2 } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { useEditorProjectTitle } from "../../project/hooks/use-editor-project";

type StatusBarProps = {
  totalDuration: number
  clipCount: number
  trackCount: number
  zoomLevel: number
  fps?: number
  uploadingCount?: number
  isBuilding?: boolean
  saveState?: RemoteSaveState
  lastSavedAt?: string | null
};

function formatRelativeTime(savedAt: string, nowMs: number): string {
  const savedMs = new Date(savedAt).getTime();
  if (Number.isNaN(savedMs))
    return "保存済み";
  const diffSec = Math.max(0, Math.round((nowMs - savedMs) / 1000));
  if (diffSec < 5)
    return "たった今保存";
  if (diffSec < 60)
    return `${diffSec}秒前に保存`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60)
    return `${diffMin}分前に保存`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24)
    return `${diffHour}時間前に保存`;
  return new Date(savedAt).toLocaleString("ja-JP");
}

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export const StatusBar = memo(({
  totalDuration,
  clipCount,
  trackCount,
  zoomLevel,
  fps = 30,
  uploadingCount = 0,
  isBuilding = false,
  saveState = "idle",
  lastSavedAt = null,
}: StatusBarProps) => {
  const projectName = useEditorProjectTitle({ fallbackTitle: "Scratch (local)" });
  const now = useNow(15_000);

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const frames = Math.floor((seconds % 1) * fps);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}:${frames.toString().padStart(2, "0")}`;
  };

  const isSaving = saveState === "saving";
  const isSaveError = saveState === "error" || saveState === "conflict";
  const isDirty = saveState === "dirty";
  const hasActivity = uploadingCount > 0 || isSaving || isBuilding || isSaveError;

  let activityLabel = "";
  if (uploadingCount > 0)
    activityLabel = `${uploadingCount}件アップロード中`;
  if (isSaving)
    activityLabel = activityLabel ? `${activityLabel} / 保存中` : "保存中";
  if (isBuilding)
    activityLabel = activityLabel ? `${activityLabel} / ビルド中` : "ビルド中";
  if (saveState === "error")
    activityLabel = activityLabel ? `${activityLabel} / 保存に失敗 (再試行中)` : "保存に失敗 (再試行中)";
  if (saveState === "conflict")
    activityLabel = activityLabel ? `${activityLabel} / 他の編集と競合` : "他の編集と競合";

  let saveLabel = "";
  if (saveState === "dirty") {
    saveLabel = lastSavedAt ? `未保存 (前回 ${formatRelativeTime(lastSavedAt, now)})` : "未保存";
  }
  else if (saveState === "success" || saveState === "idle") {
    if (lastSavedAt)
      saveLabel = formatRelativeTime(lastSavedAt, now);
  }

  return (
    <div
      className="relative z-20 flex h-7 shrink-0 items-center justify-between border-t border-(--border-default) bg-(--surface-0) px-4 text-xs text-(--text-faint) select-none"
      role="status"
      aria-live="polite"
    >
      {/* Left - Project info */}
      <div className="flex items-center gap-3">
        <span className="max-w-[150px] truncate font-medium text-(--text-tertiary)" title={projectName}>
          {projectName}
        </span>
        <span className="text-white/10">|</span>
        <span className="font-mono">{formatDuration(totalDuration)}</span>
        <span className="text-white/10">|</span>
        <span>
          {clipCount}
          {" "}
          clips
        </span>
        <span className="text-white/10">|</span>
        <span>
          {trackCount}
          {" "}
          tracks
        </span>
      </div>

      {/* Center - Activity indicators */}
      <div className="flex items-center gap-3">
        {hasActivity && (
          <div className="flex items-center gap-2 text-xs">
            {isSaveError
              ? <AlertTriangle className="size-3 text-red-400" aria-hidden />
              : <Loader2 className="size-3 animate-spin text-(--accent-primary)" aria-hidden />}
            <span className={cn(isSaveError ? "text-red-400" : "text-(--accent-primary)")}>
              {activityLabel}
            </span>
          </div>
        )}
      </div>

      {/* Right - Save state, Zoom and FPS */}
      <div className="flex items-center gap-3 font-mono">
        {saveLabel && (
          <>
            <span className={cn(isDirty ? "text-amber-400" : "text-(--text-muted)")} title={lastSavedAt ?? undefined}>
              {saveLabel}
            </span>
            <span className="text-white/10">|</span>
          </>
        )}
        <span>
          Zoom:
          {" "}
          {Math.round(zoomLevel)}
          px/s
        </span>
        <span className="text-white/10">|</span>
        <span>
          {fps}
          {" "}
          fps
        </span>
      </div>
    </div>
  );
});

StatusBar.displayName = "StatusBar";
