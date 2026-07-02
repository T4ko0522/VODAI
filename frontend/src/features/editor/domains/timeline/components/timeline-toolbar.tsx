"use client";

import { memo } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  LoopIcon,
  MaximizeIcon,
  PauseIcon,
  PlayIcon,
  RedoIcon,
  SkipBackIcon,
  SkipForwardIcon,
  UndoIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "../../../shared/components/icons";
import { getNextZoom, getPrevZoom } from "../utils/timeline-scale";

function formatTimecode(seconds: number, frameRate = 30) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const frames = Math.floor((seconds % 1) * frameRate);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}:${frames.toString().padStart(2, "0")}`;
}

type TimelineToolbarProps = {
  activeTab: "timeline" | "errors"
  onTabChange: (tab: "timeline" | "errors") => void
  hasErrors: boolean
  currentTime: number
  duration: number
  isPlaying: boolean
  isLooping: boolean
  zoomLevel: number
  selectedClipCount: number
  isRendering?: boolean
  renderProgress?: number
  renderedPreviewUrl?: string | null
  isPreviewStale?: boolean
  isPreviewPlayback?: boolean
  frameRate?: number
  historyCount?: number
  futureCount?: number
  onUndo?: () => void
  onRedo?: () => void
  onPlayPause: () => void
  onSeek: (time: number) => void
  onToggleLoop: () => void
  onZoomChange: (zoom: number) => void
  onRenderPreview?: () => void
  onCancelRender?: () => void
  onTogglePreviewPlayback?: () => void
  onZoomToFit?: () => void
};

export const TimelineToolbar = memo(({
  activeTab,
  onTabChange,
  hasErrors,
  currentTime,
  duration,
  isPlaying,
  isLooping,
  zoomLevel,
  selectedClipCount,
  isRendering = false,
  renderProgress = 0,
  renderedPreviewUrl = null,
  isPreviewStale = false,
  isPreviewPlayback = false,
  frameRate = 30,
  historyCount = 0,
  futureCount = 0,
  onUndo,
  onRedo,
  onPlayPause,
  onSeek,
  onToggleLoop,
  onZoomChange,
  onRenderPreview,
  onCancelRender,
  onTogglePreviewPlayback,
  onZoomToFit,
}: TimelineToolbarProps) => {
  const frameDuration = 1 / frameRate;

  const stepFrame = (direction: 1 | -1) => {
    const newTime = Math.max(0, Math.min(duration, currentTime + frameDuration * direction));
    onSeek(newTime);
  };

  const jumpToStart = () => onSeek(0);
  const jumpToEnd = () => onSeek(duration);

  return (
    <TooltipProvider delayDuration={300}>
      <div className="z-30 grid min-h-10 min-w-0 shrink-0 grid-cols-[auto_1fr_auto] items-center border-b border-neutral-800 bg-neutral-900 px-3 py-1">
        {/* Left: Tab Switcher + Undo/Redo */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onTabChange("timeline")}
              className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                activeTab === "timeline"
                  ? "bg-neutral-800 text-white"
                  : "text-neutral-500 hover:text-neutral-300"
              }`}
            >
              タイムライン
            </button>
            <button
              type="button"
              onClick={() => onTabChange("errors")}
              className={`flex items-center gap-1 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                activeTab === "errors"
                  ? "bg-neutral-800 text-white"
                  : "text-neutral-500 hover:text-neutral-300"
              }`}
            >
              問題
              {hasErrors && (
                <span className="flex size-4 items-center justify-center rounded-full bg-red-500/80 text-[10px] font-bold text-white">
                  1
                </span>
              )}
            </button>
          </div>

          {onUndo && onRedo && (
            <>
              <div className="h-4 w-px bg-neutral-700" />
              <div className="flex items-center gap-0.5 rounded-sm border border-neutral-700/50 bg-neutral-800/50 p-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={`size-6 hover:bg-neutral-700/50 ${historyCount > 0 ? "text-neutral-200 hover:text-white" : "cursor-not-allowed text-neutral-600"}`}
                      onClick={onUndo}
                      disabled={historyCount === 0}
                      aria-label="元に戻す (Ctrl+Z)"
                    >
                      <UndoIcon className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">
                    Undo (Ctrl+Z)
                    {historyCount > 0 && ` • ${historyCount}`}
                  </TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={`size-6 hover:bg-neutral-700/50 ${futureCount > 0 ? "text-neutral-200 hover:text-white" : "cursor-not-allowed text-neutral-600"}`}
                      onClick={onRedo}
                      disabled={futureCount === 0}
                      aria-label="やり直す (Ctrl+Shift+Z)"
                    >
                      <RedoIcon className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">
                    Redo (Ctrl+Shift+Z)
                    {futureCount > 0 && ` • ${futureCount}`}
                  </TooltipContent>
                </Tooltip>
              </div>
            </>
          )}

          {/* Selection Count Badge */}
          {selectedClipCount > 1 && (
            <>
              <div className="h-4 w-px bg-neutral-700" />
              <div className="rounded-sm border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-400">
                {selectedClipCount}
                {" "}
                Selected
              </div>
            </>
          )}

          {/* Render Preview Controls */}
          {onRenderPreview && (
            <>
              <div className="h-4 w-px bg-neutral-700" />
              <div className="flex items-center gap-2">
                {isRendering
                  ? (
                      <div className="flex items-center gap-2">
                        <div className="flex items-center gap-2 rounded-sm border border-amber-500/30 bg-amber-500/10 px-3 py-1">
                          <div className="size-3 animate-spin rounded-full border-2 border-amber-500 border-t-transparent" />
                          <span className="text-[10px] font-bold tracking-wider text-amber-400 uppercase">
                            Rendering
                            {" "}
                            {renderProgress.toFixed(0)}
                            %
                          </span>
                        </div>
                        <button
                          onClick={onCancelRender}
                          className="rounded-sm border border-red-500/30 bg-red-500/10 px-2 py-1 text-[10px] font-bold text-red-400 uppercase transition-colors hover:bg-red-500/20"
                        >
                          Cancel
                        </button>
                      </div>
                    )
                  : (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={onRenderPreview}
                          className={`flex items-center gap-2 rounded-sm border px-3 py-1 transition-all ${
                            renderedPreviewUrl && !isPreviewStale
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                              : isPreviewStale
                                ? "border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
                                : "border-blue-500/30 bg-blue-500/10 text-blue-400 hover:bg-blue-500/20"
                          }`}
                        >
                          <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            {renderedPreviewUrl && !isPreviewStale
                              ? <path d="M20 6L9 17l-5-5" />
                              : isPreviewStale
                                ? (
                                    <>
                                      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                                      <path d="M21 3v5h-5" />
                                    </>
                                  )
                                : <polygon points="5 3 19 12 5 21 5 3" />}
                          </svg>
                          <span className="text-[10px] font-bold tracking-wider uppercase">
                            {renderedPreviewUrl && !isPreviewStale ? "レンダ済み" : isPreviewStale ? "再レンダ" : "レンダ"}
                          </span>
                        </button>

                        {renderedPreviewUrl && !isPreviewStale && onTogglePreviewPlayback && (
                          <button
                            onClick={onTogglePreviewPlayback}
                            className={`flex items-center gap-2 rounded-sm border px-3 py-1 transition-all ${
                              isPreviewPlayback
                                ? "border-cyan-500/50 bg-cyan-500/20 text-cyan-300"
                                : "border-cyan-500/30 bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20"
                            }`}
                          >
                            <EyeIcon className="size-3.5" />
                            <span className="text-[10px] font-bold tracking-wider uppercase">
                              {isPreviewPlayback ? "プレビュー終了" : "プレビュー再生"}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
              </div>
            </>
          )}
        </div>

        {/* Center: Transport Controls + Timecode */}
        <div className="flex items-center justify-center gap-3">
          <div className="flex items-center gap-0.5 rounded-sm border border-neutral-700/50 bg-neutral-800/50 p-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6 text-neutral-500 hover:bg-neutral-700/50 hover:text-white" onClick={jumpToStart} aria-label="先頭に移動 (Home)">
                  <SkipBackIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Jump to Start (Home)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6 text-neutral-500 hover:bg-neutral-700/50 hover:text-white" onClick={() => stepFrame(-1)} aria-label="前のフレーム (,)">
                  <ChevronLeftIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Previous Frame (,)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-7 text-white hover:bg-blue-600/30 hover:text-blue-300" onClick={onPlayPause} aria-label={isPlaying ? "一時停止" : "再生"}>
                  {isPlaying ? <PauseIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">{isPlaying ? "Pause (Space/K)" : "Play (Space/K)"}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6 text-neutral-500 hover:bg-neutral-700/50 hover:text-white" onClick={() => stepFrame(1)} aria-label="次のフレーム (.)">
                  <ChevronRightIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Next Frame (.)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6 text-neutral-500 hover:bg-neutral-700/50 hover:text-white" onClick={jumpToEnd} aria-label="末尾に移動 (End)">
                  <SkipForwardIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Jump to End (End)</TooltipContent>
            </Tooltip>

            <div className="mx-0.5 h-4 w-px bg-neutral-700" />

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={`size-6 hover:bg-neutral-700/50 ${isLooping ? "text-blue-400" : "text-neutral-500 hover:text-white"}`}
                  onClick={onToggleLoop}
                  aria-label={isLooping ? "ループ再生を無効化" : "ループ再生を有効化"}
                >
                  <LoopIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">{isLooping ? "Disable Loop (L)" : "Enable Loop (L)"}</TooltipContent>
            </Tooltip>
          </div>

          <div className="flex items-center gap-1.5 font-mono text-xs">
            <span className="font-bold text-blue-400 tabular-nums">
              {formatTimecode(currentTime, frameRate)}
            </span>
            <span className="text-neutral-600">/</span>
            <span className="text-neutral-400 tabular-nums">{formatTimecode(duration, frameRate)}</span>
          </div>
        </div>

        {/* Right: Zoom Controls */}
        <div className="flex shrink-0 items-center justify-end gap-2">
          <div className="flex items-center gap-2 rounded-md border border-neutral-700 bg-neutral-800/50 p-1">
            <button
              onClick={() => onZoomChange(getPrevZoom(zoomLevel))}
              className="rounded-sm p-1 text-neutral-500 hover:bg-white/6 hover:text-neutral-200"
              aria-label="ズームアウト"
            >
              <ZoomOutIcon className="size-3.5" />
            </button>
            {onZoomToFit && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={onZoomToFit}
                    className="rounded-sm p-1 text-neutral-500 hover:bg-white/6 hover:text-neutral-200"
                    aria-label="タイムラインをフィット表示 (Shift+Z)"
                  >
                    <MaximizeIcon className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">Zoom to Fit (Shift+Z)</TooltipContent>
              </Tooltip>
            )}
            <div className="flex w-20 items-center justify-center border-x border-neutral-700 px-2">
              <span className="font-mono text-[10px] text-neutral-500">
                {Math.round(zoomLevel)}
                px/s
              </span>
            </div>
            <button
              onClick={() => onZoomChange(getNextZoom(zoomLevel))}
              className="rounded-sm p-1 text-neutral-500 hover:bg-white/6 hover:text-neutral-200"
              aria-label="ズームイン"
            >
              <ZoomInIcon className="size-3.5" />
            </button>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
});

TimelineToolbar.displayName = "TimelineToolbar";
