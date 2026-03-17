"use client";

import { Loader2 } from "lucide-react";
import { memo } from "react";
import { useEditorProjectTitle } from "../../project/hooks/use-editor-project";

type StatusBarProps = {
  totalDuration: number
  clipCount: number
  trackCount: number
  zoomLevel: number
  fps?: number
  uploadingCount?: number
  isSaving?: boolean
  isBuilding?: boolean
};

export const StatusBar = memo(({
  totalDuration,
  clipCount,
  trackCount,
  zoomLevel,
  fps = 30,
  uploadingCount = 0,
  isSaving = false,
  isBuilding = false,
}: StatusBarProps) => {
  const projectName = useEditorProjectTitle({ fallbackTitle: "Scratch (local)" });

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const frames = Math.floor((seconds % 1) * fps);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}:${frames.toString().padStart(2, "0")}`;
  };

  const hasActivity = uploadingCount > 0 || isSaving || isBuilding;

  return (
    <div
      className="relative z-20 flex h-7 shrink-0 items-center justify-between border-t border-(--border-default) bg-(--surface-0) px-4 text-[11px] text-neutral-500 select-none"
      role="status"
      aria-live="polite"
    >
      {/* Left - Project info */}
      <div className="flex items-center gap-3">
        <span className="max-w-[150px] truncate font-medium text-neutral-300" title={projectName}>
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
          <div className="flex items-center gap-2 text-[10px]">
            <Loader2 className="size-3 animate-spin text-blue-400" />
            <span className="text-blue-400">
              {[
                uploadingCount > 0 && `${uploadingCount}件アップロード中`,
                isSaving && "保存中",
                isBuilding && "ビルド中",
              ].filter(Boolean).join(" / ")}
            </span>
          </div>
        )}
      </div>

      {/* Right - Zoom and FPS */}
      <div className="flex items-center gap-3 font-mono">
        <span>
          Zoom:
          {Math.round(zoomLevel * 10)}
          %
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
