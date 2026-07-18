"use client";

import type { PlaybackRate } from "../../../constants";
import type { SnapConfig, SnapOptionKey } from "../hooks/use-timeline-snap";
import { Expand, Shrink } from "lucide-react";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { PLAYBACK_RATE_OPTIONS } from "../../../constants";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  LoopIcon,
  MagnetIcon,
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

const GRID_INTERVAL_OPTIONS = [
  { value: 0.1, label: "0.1 秒" },
  { value: 0.5, label: "0.5 秒" },
  { value: 1, label: "1 秒" },
  { value: 5, label: "5 秒" },
] as const;

const SNAP_OPTION_ITEMS: { key: SnapOptionKey, label: string }[] = [
  { key: "toGrid", label: "グリッド" },
  { key: "toClips", label: "クリップ端" },
  { key: "toPlayhead", label: "再生ヘッド" },
];

function formatTimecode(seconds: number, frameRate = 30) {
  const safeSeconds = Math.max(0, seconds);
  // 秒から直接 mins/secs/frames を導出すると IEEE754 の丸め誤差で 1 フレームずれることがあるため、
  // 総フレーム数へ丸めてから分解する。
  const totalFrames = Math.round(safeSeconds * frameRate);
  const frames = totalFrames % frameRate;
  const secs = Math.floor(totalFrames / frameRate) % 60;
  const mins = Math.floor(totalFrames / frameRate / 60);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}:${frames.toString().padStart(2, "0")}`;
}

function formatPlaybackRate(rate: number): string {
  return `${rate}x`;
}

type TimelineToolbarProps = {
  activeTab: "timeline" | "errors"
  onTabChange: (tab: "timeline" | "errors") => void
  errorCount: number
  currentTime: number
  duration: number
  isPlaying: boolean
  isLooping: boolean
  zoomLevel: number
  selectedClipCount: number
  snapConfig: SnapConfig
  frameRate?: number
  historyCount?: number
  futureCount?: number
  playbackRate: number
  isPreviewFullscreen: boolean
  onPlaybackRateChange: (rate: PlaybackRate) => void
  onTogglePreviewFullscreen: () => void
  onToggleSnapEnabled: () => void
  onToggleSnapOption: (key: SnapOptionKey) => void
  onGridIntervalChange: (interval: number) => void
  onUndo?: () => void
  onRedo?: () => void
  onPlayPause: () => void
  onSeek: (time: number) => void
  onToggleLoop: () => void
  onZoomChange: (zoom: number) => void
  onZoomToFit: () => void
};

export const TimelineToolbar = memo(({
  activeTab,
  onTabChange,
  errorCount,
  currentTime,
  duration,
  isPlaying,
  isLooping,
  zoomLevel,
  selectedClipCount,
  snapConfig,
  frameRate = 30,
  historyCount = 0,
  futureCount = 0,
  playbackRate,
  isPreviewFullscreen,
  onPlaybackRateChange,
  onTogglePreviewFullscreen,
  onToggleSnapEnabled,
  onToggleSnapOption,
  onGridIntervalChange,
  onUndo,
  onRedo,
  onPlayPause,
  onSeek,
  onToggleLoop,
  onZoomChange,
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
      <div className="z-30 grid min-h-10 min-w-0 shrink-0 grid-cols-[auto_1fr_auto] items-center border-b border-(--border-subtle) bg-(--surface-1) px-3 py-1">
        {/* Left: Tab Switcher + Undo/Redo */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onTabChange("timeline")}
              className={`rounded-sm px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === "timeline"
                  ? "bg-(--surface-2) text-white"
                  : "text-(--text-faint) hover:text-(--text-tertiary)"
              }`}
            >
              タイムライン
            </button>
            <button
              type="button"
              onClick={() => onTabChange("errors")}
              className={`flex items-center gap-1 rounded-sm px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === "errors"
                  ? "bg-(--surface-2) text-white"
                  : "text-(--text-faint) hover:text-(--text-tertiary)"
              }`}
            >
              問題
              {errorCount > 0 && (
                <span className="flex size-4 items-center justify-center rounded-full bg-red-500/80 text-xs font-bold text-white">
                  {errorCount}
                </span>
              )}
            </button>
          </div>

          {onUndo && onRedo && (
            <>
              <div className="h-4 w-px bg-(--surface-3)" />
              <div className="flex items-center gap-0.5 rounded-sm border border-(--border-default)/50 bg-(--surface-2)/50 p-0.5">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={`size-6 hover:bg-(--surface-3)/50 ${historyCount > 0 ? "text-(--text-secondary) hover:text-white" : "cursor-not-allowed text-(--text-faint)"}`}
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
                      className={`size-6 hover:bg-(--surface-3)/50 ${futureCount > 0 ? "text-(--text-secondary) hover:text-white" : "cursor-not-allowed text-(--text-faint)"}`}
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
              <div className="h-4 w-px bg-(--surface-3)" />
              <div className="rounded-sm border border-(--accent-border) bg-(--accent-bg-subtle) px-2 py-0.5 text-xs font-medium text-(--accent-primary)">
                {selectedClipCount}
                {" "}
                Selected
              </div>
            </>
          )}

        </div>

        {/* Center: Transport Controls + Timecode */}
        <div className="flex items-center justify-center gap-3">
          <div className="flex items-center gap-0.5 rounded-sm border border-(--border-default)/50 bg-(--surface-2)/50 p-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6 text-(--text-faint) hover:bg-(--surface-3)/50 hover:text-white" onClick={jumpToStart} aria-label="先頭に移動 (Home)">
                  <SkipBackIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Jump to Start (Home)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6 text-(--text-faint) hover:bg-(--surface-3)/50 hover:text-white" onClick={() => stepFrame(-1)} aria-label="前のフレーム (,)">
                  <ChevronLeftIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Previous Frame (,)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-7 text-white hover:bg-(--accent-primary)/30 hover:text-(--accent-hover)" onClick={onPlayPause} aria-label={isPlaying ? "一時停止" : "再生"}>
                  {isPlaying ? <PauseIcon className="size-3.5" /> : <PlayIcon className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">{isPlaying ? "Pause (Space/K)" : "Play (Space/K)"}</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6 text-(--text-faint) hover:bg-(--surface-3)/50 hover:text-white" onClick={() => stepFrame(1)} aria-label="次のフレーム (.)">
                  <ChevronRightIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Next Frame (.)</TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-6 text-(--text-faint) hover:bg-(--surface-3)/50 hover:text-white" onClick={jumpToEnd} aria-label="末尾に移動 (End)">
                  <SkipForwardIcon className="size-3" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Jump to End (End)</TooltipContent>
            </Tooltip>

            <div className="mx-0.5 h-4 w-px bg-(--surface-3)" />

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className={`size-6 hover:bg-(--surface-3)/50 ${isLooping ? "text-(--accent-primary)" : "text-(--text-faint) hover:text-white"}`}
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
            <span className="font-bold text-(--accent-primary) tabular-nums">
              {formatTimecode(currentTime, frameRate)}
            </span>
            <span className="text-(--text-faint)">/</span>
            <span className="text-(--text-muted) tabular-nums">{formatTimecode(duration, frameRate)}</span>
          </div>

          <div className="flex items-center gap-0.5 rounded-sm border border-(--border-default)/50 bg-(--surface-2)/50 p-0.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex h-6 min-w-9 items-center justify-center rounded-sm px-1.5 font-mono text-xs text-(--text-faint) transition-colors hover:bg-(--surface-3)/50 hover:text-white"
                  aria-label={`再生速度 ${formatPlaybackRate(playbackRate)}`}
                >
                  {formatPlaybackRate(playbackRate)}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="center" className="w-24">
                <DropdownMenuRadioGroup
                  value={String(playbackRate)}
                  onValueChange={(value) => {
                    const nextRate = PLAYBACK_RATE_OPTIONS.find(rate => String(rate) === value);
                    if (nextRate !== undefined)
                      onPlaybackRateChange(nextRate);
                  }}
                >
                  {PLAYBACK_RATE_OPTIONS.map(rate => (
                    <DropdownMenuRadioItem
                      key={rate}
                      value={String(rate)}
                      onSelect={e => e.preventDefault()}
                    >
                      {formatPlaybackRate(rate)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-(--text-faint) hover:bg-(--surface-3)/50 hover:text-white"
                  onClick={onTogglePreviewFullscreen}
                  aria-label={isPreviewFullscreen ? "フルスクリーンを終了" : "プレビューをフルスクリーンにする"}
                >
                  {isPreviewFullscreen ? <Shrink className="size-3.5" /> : <Expand className="size-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">{isPreviewFullscreen ? "Exit Fullscreen" : "Fullscreen"}</TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* Right: Snap + Zoom Controls */}
        <div className="flex shrink-0 items-center justify-end gap-2">
          <div className="flex items-center gap-0.5 rounded-md border border-(--border-default) bg-(--surface-2)/50 p-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={onToggleSnapEnabled}
                  className={`rounded-sm p-1 transition-colors hover:bg-white/6 ${
                    snapConfig.enabled ? "text-(--accent-primary)" : "text-(--text-faint) hover:text-(--text-secondary)"
                  }`}
                  aria-label={snapConfig.enabled ? "スナップを無効化" : "スナップを有効化"}
                  aria-pressed={snapConfig.enabled}
                >
                  <MagnetIcon className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                {snapConfig.enabled ? "スナップ: ON" : "スナップ: OFF"}
              </TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="rounded-sm p-1 text-(--text-faint) hover:bg-white/6 hover:text-(--text-secondary)"
                  aria-label="スナップ設定"
                >
                  <ChevronDownIcon className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuLabel>スナップ対象</DropdownMenuLabel>
                {SNAP_OPTION_ITEMS.map(item => (
                  <DropdownMenuCheckboxItem
                    key={item.key}
                    checked={snapConfig[item.key]}
                    onCheckedChange={() => onToggleSnapOption(item.key)}
                    onSelect={e => e.preventDefault()}
                  >
                    {item.label}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>グリッド間隔</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={String(snapConfig.gridInterval)}
                  onValueChange={value => onGridIntervalChange(Number(value))}
                >
                  {GRID_INTERVAL_OPTIONS.map(option => (
                    <DropdownMenuRadioItem
                      key={option.value}
                      value={String(option.value)}
                      onSelect={e => e.preventDefault()}
                    >
                      {option.label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="flex items-center gap-2 rounded-md border border-(--border-default) bg-(--surface-2)/50 p-1">
            <button
              type="button"
              onClick={() => onZoomChange(getPrevZoom(zoomLevel))}
              className="rounded-sm p-1 text-(--text-faint) hover:bg-white/6 hover:text-(--text-secondary)"
              aria-label="ズームアウト"
            >
              <ZoomOutIcon className="size-3.5" />
            </button>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={onZoomToFit}
                  className="rounded-sm p-1 text-(--text-faint) hover:bg-white/6 hover:text-(--text-secondary)"
                  aria-label="タイムラインをフィット表示"
                >
                  <MaximizeIcon className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Zoom to Fit</TooltipContent>
            </Tooltip>
            <div className="flex w-20 items-center justify-center border-x border-(--border-default) px-2">
              <span className="font-mono text-xs text-(--text-faint)">
                {Math.round(zoomLevel)}
                px/s
              </span>
            </div>
            <button
              type="button"
              onClick={() => onZoomChange(getNextZoom(zoomLevel))}
              className="rounded-sm p-1 text-(--text-faint) hover:bg-white/6 hover:text-(--text-secondary)"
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
