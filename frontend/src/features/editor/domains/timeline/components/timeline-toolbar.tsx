"use client";

import type { SnapConfig } from "../hooks/use-timeline-snap";

import { memo } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  FlagIcon,
  LoopIcon,
  MagnetIcon,
  MaximizeIcon,
  PauseIcon,
  PlayIcon,
  RedoIcon,
  ScissorsIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SplitIcon,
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
  currentTime: number
  duration: number
  isPlaying: boolean
  isLooping: boolean
  tool: "select" | "razor"
  zoomLevel: number
  selectedClipCount: number
  snapConfig: SnapConfig
  showSnapMenu: boolean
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
  onShowShortcuts?: () => void
  onPlayPause: () => void
  onSeek: (time: number) => void
  onToggleLoop: () => void
  onToolChange: (tool: "select" | "razor") => void
  onSplitAtPlayhead: () => void
  onZoomChange: (zoom: number) => void
  onToggleSnap: () => void
  onToggleSnapOption: (key: keyof SnapConfig) => void
  onSetGridInterval: (interval: number) => void
  onSetShowSnapMenu: (show: boolean) => void
  onRenderPreview?: () => void
  onCancelRender?: () => void
  onTogglePreviewPlayback?: () => void
  onAddMarker?: () => void
  onZoomToFit?: () => void
};

export const TimelineToolbar = memo(({
  currentTime,
  duration,
  isPlaying,
  isLooping,
  tool,
  zoomLevel,
  selectedClipCount,
  snapConfig,
  showSnapMenu,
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
  onShowShortcuts,
  onPlayPause,
  onSeek,
  onToggleLoop,
  onToolChange,
  onSplitAtPlayhead,
  onZoomChange,
  onToggleSnap,
  onToggleSnapOption,
  onSetGridInterval,
  onSetShowSnapMenu,
  onRenderPreview,
  onCancelRender,
  onTogglePreviewPlayback,
  onAddMarker,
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
      <div className="z-30 flex h-10 min-w-0 shrink-0 items-center justify-between overflow-x-auto border-b border-neutral-800 bg-neutral-900 px-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex shrink-0 items-center gap-3">
          {onUndo && onRedo && (
            <>
              <div className="flex items-center gap-0.5 rounded-sm border border-neutral-700/50 bg-neutral-800/50 p-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={`size-6 hover:bg-neutral-700/50 ${historyCount > 0 ? "text-neutral-200 hover:text-white" : "cursor-not-allowed text-neutral-600"}`}
                      onClick={onUndo}
                      disabled={historyCount === 0}
                    >
                      <UndoIcon className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">
                    Undo (Ctrl+Z)
                    {" "}
                    {historyCount > 0 && `• ${historyCount}`}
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
                    >
                      <RedoIcon className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="text-xs">
                    Redo (Ctrl+Shift+Z)
                    {" "}
                    {futureCount > 0 && `• ${futureCount}`}
                  </TooltipContent>
                </Tooltip>
              </div>

              <div className="h-4 w-px bg-neutral-700" />
            </>
          )}

          <div className="flex items-center gap-0.5 rounded-sm border border-neutral-700/50 bg-neutral-800/50 p-0.5">
            {/* Jump to Start */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-neutral-500 hover:bg-neutral-700/50 hover:text-white"
                  onClick={jumpToStart}
                >
                  <SkipBackIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                Jump to Start (Home)
              </TooltipContent>
            </Tooltip>

            {/* Previous Frame */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-neutral-500 hover:bg-neutral-700/50 hover:text-white"
                  onClick={() => stepFrame(-1)}
                >
                  <ChevronLeftIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                Previous Frame (,)
              </TooltipContent>
            </Tooltip>

            {/* Play/Pause */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 text-white hover:bg-blue-600/30 hover:text-blue-300"
                  onClick={onPlayPause}
                >
                  {isPlaying ? <PauseIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                {isPlaying ? "Pause (Space/K)" : "Play (Space/K)"}
              </TooltipContent>
            </Tooltip>

            {/* Next Frame */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-neutral-500 hover:bg-neutral-700/50 hover:text-white"
                  onClick={() => stepFrame(1)}
                >
                  <ChevronRightIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                Next Frame (.)
              </TooltipContent>
            </Tooltip>

            {/* Jump to End */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-neutral-500 hover:bg-neutral-700/50 hover:text-white"
                  onClick={jumpToEnd}
                >
                  <SkipForwardIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                Jump to End (End)
              </TooltipContent>
            </Tooltip>

            <div className="mx-0.5 h-4 w-px bg-neutral-700" />

            {/* Loop Toggle */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={`size-6 hover:bg-neutral-700/50 ${isLooping ? "text-blue-400" : "text-neutral-500 hover:text-white"}`}
                  onClick={onToggleLoop}
                >
                  <LoopIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                {isLooping ? "Disable Loop (L)" : "Enable Loop (L)"}
              </TooltipContent>
            </Tooltip>
          </div>

          {/* Timecode Display */}
          <div className="flex items-center gap-1.5 font-mono text-xs">
            <span className="font-bold text-blue-400 tabular-nums">
              {formatTimecode(currentTime, frameRate)}
            </span>
            <span className="text-neutral-600">/</span>
            <span className="text-neutral-400 tabular-nums">{formatTimecode(duration, frameRate)}</span>
          </div>

          <div className="h-4 w-px bg-neutral-700" />

          {/* Tool Group */}
          <div className="flex items-center gap-1">
            <div
              className={`flex cursor-pointer items-center gap-2 rounded-sm border px-2 py-0.5 transition-all select-none ${
                tool === "razor"
                  ? "border-blue-500/30 bg-blue-500/10 text-blue-400"
                  : "border-transparent text-neutral-400 hover:text-neutral-200"
              }`}
              onClick={() => onToolChange(tool === "select" ? "razor" : "select")}
              title="Toggle Razor Tool (C)"
            >
              {tool === "razor"
                ? (
                    <ScissorsIcon className="size-3.5" />
                  )
                : (
                    <div className="size-3.5 rounded-sm border-2 border-current" />
                  )}
              <span className="text-[10px] font-bold tracking-wider uppercase">
                {tool === "razor" ? "Razor" : "Select"}
              </span>
            </div>

            <div
              className="flex cursor-pointer items-center gap-2 rounded-sm border border-transparent px-2 py-0.5 text-neutral-400 transition-colors hover:bg-neutral-700/50 hover:text-neutral-200"
              onClick={onSplitAtPlayhead}
              title="Split at Playhead (S)"
            >
              <SplitIcon className="size-3.5" />
              <span className="text-[10px] font-bold tracking-wider uppercase">Split</span>
            </div>
          </div>

          {/* Render Preview Controls */}
          {onRenderPreview && (
            <>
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
                          title={
                            renderedPreviewUrl && !isPreviewStale
                              ? "Preview rendered - click to re-render"
                              : isPreviewStale
                                ? "Timeline changed - click to update preview"
                                : "Render preview video for playback"
                          }
                        >
                          {renderedPreviewUrl && !isPreviewStale
                            ? (
                                <svg
                                  className="size-3.5"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                >
                                  <path d="M20 6L9 17l-5-5" />
                                </svg>
                              )
                            : isPreviewStale
                              ? (
                                  <svg
                                    className="size-3.5"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                  >
                                    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                                    <path d="M21 3v5h-5" />
                                  </svg>
                                )
                              : (
                                  <svg
                                    className="size-3.5"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                  >
                                    <polygon points="5 3 19 12 5 21 5 3" />
                                  </svg>
                                )}
                          <span className="text-[10px] font-bold tracking-wider uppercase">
                            {renderedPreviewUrl && !isPreviewStale ? "Rendered" : isPreviewStale ? "Re-render" : "Render"}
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
                            title={isPreviewPlayback ? "Exit preview mode (back to live)" : "Watch rendered preview"}
                          >
                            <EyeIcon className="size-3.5" />
                            <span className="text-[10px] font-bold tracking-wider uppercase">
                              {isPreviewPlayback ? "Exit Preview" : "Play Preview"}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
              </div>
              <div className="h-4 w-px bg-neutral-700" />
            </>
          )}

          {/* Snapping Controls */}
          <div className="relative" onClick={e => e.stopPropagation()}>
            <div className="flex items-center rounded-sm border border-neutral-700/50 bg-neutral-800/50 p-0.5">
              <button
                onClick={onToggleSnap}
                className={`rounded-sm p-1 transition-colors ${
                  snapConfig.enabled
                    ? "bg-blue-500/10 text-blue-400"
                    : "text-neutral-600 hover:text-white"
                }`}
                title="Toggle Snapping (N)"
              >
                <MagnetIcon className="size-3.5" />
              </button>
              <div className="mx-0.5 h-3.5 w-px bg-neutral-700" />
              <button
                onClick={() => onSetShowSnapMenu(!showSnapMenu)}
                className={`rounded-sm p-0.5 text-neutral-500 hover:bg-neutral-700/50 ${
                  showSnapMenu ? "bg-neutral-800/50 text-neutral-400" : ""
                }`}
              >
                <ChevronDownIcon className="size-3" />
              </button>
            </div>

            {showSnapMenu && (
              <div className="absolute top-full left-0 z-50 mt-1 flex w-48 flex-col gap-1 rounded-lg border border-neutral-700 bg-neutral-900 py-2 shadow-xl">
                <div className="px-3 py-1 text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
                  Snap Targets
                </div>
                {[
                  { key: "toGrid" as const, label: "Snap to Grid" },
                  { key: "toClips" as const, label: "Snap to Clips" },
                  { key: "toPlayhead" as const, label: "Snap to Playhead" },
                ].map(opt => (
                  <div
                    key={opt.key}
                    className="group flex cursor-pointer items-center justify-between px-3 py-1.5 hover:bg-neutral-700/50"
                    onClick={() => onToggleSnapOption(opt.key)}
                  >
                    <span className="text-xs text-neutral-400">{opt.label}</span>
                    {snapConfig[opt.key] && <CheckIcon className="size-3 text-blue-400" />}
                  </div>
                ))}
                <div className="my-1 h-px bg-neutral-700" />
                <div className="px-3 py-1 text-[10px] font-bold tracking-wider text-neutral-600 uppercase">
                  Grid Interval
                </div>
                {[0.1, 0.25, 0.5, 1.0].map(val => (
                  <div
                    key={val}
                    className="flex cursor-pointer items-center justify-between px-3 py-1.5 hover:bg-neutral-700/50"
                    onClick={() => onSetGridInterval(val)}
                  >
                    <span className="text-xs text-neutral-400">
                      {val}
                      s
                    </span>
                    {snapConfig.gridInterval === val && (
                      <div className="size-1.5 rounded-full bg-blue-500" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Selection Count Badge */}
          {selectedClipCount > 1 && (
            <div className="rounded-sm border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-400">
              {selectedClipCount}
              {" "}
              Clips Selected
            </div>
          )}
        </div>

        {/* Right side - Zoom Controls and Shortcuts */}
        <div className="flex shrink-0 items-center gap-3">
          {onAddMarker && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={onAddMarker}
                  className="rounded-sm p-1.5 text-neutral-500 transition-colors hover:bg-white/6 hover:text-yellow-400"
                >
                  <FlagIcon className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                Add Marker (M)
              </TooltipContent>
            </Tooltip>
          )}

          {onShowShortcuts && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={onShowShortcuts}
                  className="flex items-center gap-1.5 rounded-sm border border-white/6 bg-white/4 px-2 py-1 text-neutral-500 transition-colors hover:bg-white/6 hover:text-neutral-200"
                >
                  <kbd className="rounded-sm bg-white/6 px-1 font-mono text-[10px]">?</kbd>
                  <span className="text-[10px] font-medium">Shortcuts</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                View Keyboard Shortcuts (?)
              </TooltipContent>
            </Tooltip>
          )}

          <div className="flex items-center gap-2 rounded-md border border-neutral-700 bg-neutral-800/50 p-1">
            <button
              onClick={() => onZoomChange(getPrevZoom(zoomLevel))}
              className="rounded-sm p-1 text-neutral-500 hover:bg-white/6 hover:text-neutral-200"
            >
              <ZoomOutIcon className="size-3.5" />
            </button>
            {onZoomToFit && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={onZoomToFit}
                    className="rounded-sm p-1 text-neutral-500 hover:bg-white/6 hover:text-neutral-200"
                  >
                    <MaximizeIcon className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs">
                  Zoom to Fit (Shift+Z)
                </TooltipContent>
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
            >
              <ZoomInIcon className="size-3.5" />
            </button>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
});
