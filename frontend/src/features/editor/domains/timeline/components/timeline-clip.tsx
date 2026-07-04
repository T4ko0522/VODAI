"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { getClipColors } from "../../../constants";
import { LockIcon, MuteIcon, VolumeIcon } from "../../../shared/components/icons";
import { useWaveformPeaks } from "../hooks/use-waveform-peaks";

function getClipBarColor(media: MediaItem | undefined, isText: boolean): string {
  if (isText)
    return getClipColors("text").bar;
  if (!media)
    return getClipColors("video").bar;
  switch (media.type) {
    case "video": return getClipColors("video").bar;
    case "audio": return getClipColors("audio").bar;
    case "image": return getClipColors("image").bar;
    default: return getClipColors("video").bar;
  }
}

// インライン音量スライダーの固定幅とクリップ端からの余白 (px)
const VOLUME_SLIDER_WIDTH = 160;
const VOLUME_SLIDER_MARGIN = 8;

type TimelineClipItemProps = {
  clip: TimelineClip
  media: MediaItem | undefined
  track: Track
  zoomLevel: number
  isSelected: boolean
  tool: "select" | "razor"
  /**
   * タイムライン可視域の左端 (コンテンツ座標)。選択中クリップにのみ渡され、
   * 音量スライダーをズームレベルに関わらず可視域内へ寄せるために使う
   */
  viewportScrollLeft?: number
  onMouseDown: (e: React.MouseEvent, mode: "move" | "trim-start" | "trim-end") => void
  onClipUpdate?: (clipId: string, changes: Partial<TimelineClip>) => void
  onToggleMute?: (clipId: string) => void
  showWaveforms?: boolean
  onContextMenu?: (e: React.MouseEvent) => void
  onKeyDown?: (e: React.KeyboardEvent) => void
  tabIndex?: number
};

export const TimelineClipItem = memo(
  ({
    clip,
    media,
    track,
    zoomLevel,
    isSelected,
    tool,
    viewportScrollLeft,
    onClipUpdate,
    onToggleMute,
    showWaveforms = true,
    onMouseDown,
    onContextMenu,
    onKeyDown,
    tabIndex = 0,
  }: TimelineClipItemProps) => {
    const isText = !!clip.textOverlay;
    const isAudio = !isText && media?.type === "audio";
    const hasAudio = !isText && (media?.type === "audio" || media?.type === "video");
    const isLocked = clip.isLocked || track.isLocked;
    const barColor = getClipBarColor(media, isText);
    const clipWidth = clip.duration * zoomLevel;
    const canShowInlineVolume = hasAudio && isSelected && !isLocked && clipWidth >= 80 && !!onClipUpdate;
    const canShowWaveform = showWaveforms && hasAudio && !!media?.url && !clip.isAudioDetached;
    const waveformData = useWaveformPeaks(media?.id, media?.url, canShowWaveform);
    const waveformCanvasRef = useRef<HTMLCanvasElement>(null);
    const clipVolume = clip.volume ?? 1;
    const [draftVolume, setDraftVolume] = useState(clipVolume);
    const [isVolumeEditing, setIsVolumeEditing] = useState(false);
    const displayedVolume = isVolumeEditing ? draftVolume : clipVolume;

    const commitVolume = useCallback((volume: number) => {
      onClipUpdate?.(clip.id, { volume });
      setIsVolumeEditing(false);
    }, [clip.id, onClipUpdate]);
    // 音量スライダーはクリップ全幅に伸ばさず固定幅にし、ズームイン中でも
    // 可視域 (viewportScrollLeft 以降) に寄せて配置する。クリップ全幅に
    // 引き伸ばすと、長いクリップではハンドルが画面外に出てしまい、
    // ズームアウトしないと操作できなくなるため。
    const clipLeft = clip.start * zoomLevel;
    const sliderWidth = Math.min(VOLUME_SLIDER_WIDTH, clipWidth - VOLUME_SLIDER_MARGIN * 2);
    const maxSliderLeft = clipWidth - sliderWidth - VOLUME_SLIDER_MARGIN;
    const volumeSliderStyle = {
      left: Math.min(
        Math.max(VOLUME_SLIDER_MARGIN, (viewportScrollLeft ?? 0) - clipLeft + VOLUME_SLIDER_MARGIN),
        Math.max(VOLUME_SLIDER_MARGIN, maxSliderLeft),
      ),
      width: sliderWidth,
    };

    useEffect(() => {
      const canvas = waveformCanvasRef.current;
      if (!canvas || !waveformData)
        return;

      const { peaks } = waveformData;
      const sourceDuration = Math.max(waveformData.duration, Number.EPSILON);
      const width = Math.max(1, Math.round(clipWidth));
      const height = 28;
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const context = canvas.getContext("2d");
      if (!context)
        return;

      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      context.strokeStyle = isSelected ? "rgba(255, 255, 255, 0.34)" : "rgba(255, 255, 255, 0.24)";
      context.lineWidth = 1;

      const startRatio = Math.max(0, clip.offset / sourceDuration);
      const endRatio = Math.min(1, (clip.offset + clip.duration) / sourceDuration);
      const startPeakIndex = Math.floor(startRatio * peaks.length);
      const endPeakIndex = Math.max(startPeakIndex + 1, Math.ceil(endRatio * peaks.length));
      const visiblePeakCount = endPeakIndex - startPeakIndex;
      const centerY = height / 2;

      context.beginPath();
      for (let x = 0; x < width; x++) {
        const peakStart = startPeakIndex + Math.floor((x / width) * visiblePeakCount);
        const peakEnd = Math.max(peakStart + 1, startPeakIndex + Math.ceil(((x + 1) / width) * visiblePeakCount));
        let peak = 0;
        for (let peakIndex = peakStart; peakIndex < peakEnd; peakIndex++) {
          peak = Math.max(peak, peaks[peakIndex] ?? 0);
        }
        const halfHeight = Math.max(1, peak * (height / 2));
        context.moveTo(x + 0.5, centerY - halfHeight);
        context.lineTo(x + 0.5, centerY + halfHeight);
      }
      context.stroke();
    }, [clip.duration, clip.offset, clipWidth, isSelected, waveformData]);

    const handleClipMouseDown = (e: React.MouseEvent, mode: "move" | "trim-start" | "trim-end") => {
      if (!isLocked) {
        onMouseDown(e, mode);
      }
    };

    const cursorClass = isLocked ? "cursor-not-allowed" : tool === "razor" ? "cursor-crosshair" : "cursor-pointer";

    // Premiere-style: dark body with colored top bar, brighter when selected
    const bodyBg = isSelected
      ? "bg-white/[0.12]"
      : "bg-white/[0.06] hover:bg-white/[0.09]";

    const borderClass = isSelected
      ? "ring-1 ring-white/40 shadow-lg shadow-black/40"
      : "ring-1 ring-white/[0.08] hover:ring-white/[0.15]";

    const lockedClass = isLocked ? "opacity-50 grayscale-[40%]" : "";

    const formatTimeForSR = (seconds: number) => {
      const mins = Math.floor(seconds / 60);
      const secs = Math.floor(seconds % 60);
      return `${mins} minutes ${secs} seconds`;
    };

    const clipLabel = isText
      ? `Text clip: "${clip.textOverlay?.text || "Untitled"}". Duration: ${formatTimeForSR(clip.duration)}. Starts at ${formatTimeForSR(clip.start)}.${isSelected ? " Selected." : ""}${isLocked ? " Locked." : ""}`
      : `${isAudio ? "Audio" : "Video"} clip: ${media?.prompt || "Untitled"}. Duration: ${formatTimeForSR(clip.duration)}. Starts at ${formatTimeForSR(clip.start)}.${isSelected ? " Selected." : ""}${isLocked ? " Locked." : ""}`;

    return (
      <div
        role="button"
        aria-label={clipLabel}
        aria-selected={isSelected}
        aria-disabled={isLocked}
        tabIndex={isLocked ? -1 : tabIndex}
        onKeyDown={onKeyDown}
        data-clip="true"
        data-clip-item="true"
        data-timeline-clip="true"
        data-clip-id={clip.id}
        className={`group/item absolute inset-y-1 flex flex-col overflow-hidden rounded-[3px] ${cursorClass} ${bodyBg} ${borderClass} ${lockedClass} transition-[background,box-shadow] duration-100 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-(--focus-ring) focus-visible:ring-offset-1 focus-visible:ring-offset-(--surface-0) ${isSelected ? "z-20" : "z-10"}`}
        style={{
          left: `${clip.start * zoomLevel}px`,
          width: `${clip.duration * zoomLevel}px`,
          opacity: track.isMuted ? 0.4 : undefined,
        }}
        onMouseDown={e => handleClipMouseDown(e, "move")}
        onContextMenu={onContextMenu}
      >
        {/* Premiere-style color bar at top */}
        <div
          className="h-[3px] w-full shrink-0"
          style={{ backgroundColor: barColor }}
        />

        {/* Mute toggle — left center */}
        {onToggleMute && (
          <button
            type="button"
            aria-label={clip.volume === 0 ? "Unmute clip" : "Mute clip"}
            className="absolute top-1/2 left-1 z-40 -translate-y-1/2 rounded-sm bg-black/60 p-0.5 opacity-0 transition-opacity group-hover/item:opacity-100 hover:bg-black/80"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMute(clip.id);
            }}
          >
            {clip.volume === 0
              ? <MuteIcon className="size-3 text-red-400" />
              : <VolumeIcon className="size-3 text-(--text-muted)" />}
          </button>
        )}

        {isLocked && (
          <div className="absolute top-1.5 right-1 z-40 rounded-sm bg-black/60 p-0.5" title="Clip is locked">
            <LockIcon className="size-3 text-(--text-muted)" />
          </div>
        )}

        {canShowWaveform && (
          <canvas
            ref={waveformCanvasRef}
            className="pointer-events-none absolute inset-x-0 bottom-1 z-0 h-1/2 opacity-90"
            aria-hidden="true"
          />
        )}

        {/* Fade indicators */}
        {clip.fadeIn && clip.fadeIn > 0 && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0 z-20"
            style={{ width: `${clip.fadeIn * zoomLevel}px` }}
          >
            <div className="absolute inset-0 bg-linear-to-r from-black/60 to-transparent" />
            <svg className="absolute inset-0 size-full" preserveAspectRatio="none">
              <polygon points="0,100% 100%,0 100%,100%" fill="white" fillOpacity="0.08" />
            </svg>
          </div>
        )}
        {clip.fadeOut && clip.fadeOut > 0 && (
          <div
            className="pointer-events-none absolute inset-y-0 right-0 z-20"
            style={{ width: `${clip.fadeOut * zoomLevel}px` }}
          >
            <div className="absolute inset-0 bg-linear-to-l from-black/60 to-transparent" />
            <svg className="absolute inset-0 size-full" preserveAspectRatio="none">
              <polygon points="0,0 100%,100% 0,100%" fill="white" fillOpacity="0.08" />
            </svg>
          </div>
        )}

        {/* Transition indicator */}
        {clip.transition && clip.transition.type !== "none" && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0 z-30 flex items-center justify-start border-r border-white/15 bg-linear-to-r from-white/20 to-transparent pl-1"
            style={{ width: `${clip.transition.duration * zoomLevel}px` }}
            aria-hidden="true"
          >
            <div className="w-full origin-left translate-y-4 -rotate-90 truncate text-[9px] font-bold text-white/70">
              {clip.transition.type.replace("-", " ")}
            </div>
          </div>
        )}

        {/* Trim handles — Premiere thin bar style */}
        {!isLocked && (
          <>
            <div
              role="slider"
              aria-label="Trim start"
              aria-valuemin={0}
              aria-valuemax={clip.start + clip.duration}
              aria-valuenow={clip.start}
              className={`group/handle absolute inset-y-0 -left-1 z-30 flex w-3 cursor-ew-resize items-center justify-center opacity-0 transition-opacity group-hover/item:opacity-100 ${isSelected ? "opacity-100" : ""}`}
              onMouseDown={e => handleClipMouseDown(e, "trim-start")}
            >
              <div className="h-8 w-[3px] rounded-full transition-colors" style={{ backgroundColor: barColor }} />
            </div>

            <div
              role="slider"
              aria-label="Trim end"
              aria-valuemin={clip.start}
              aria-valuemax={clip.start + clip.duration + 10}
              aria-valuenow={clip.start + clip.duration}
              className={`group/handle absolute inset-y-0 -right-1 z-30 flex w-3 cursor-ew-resize items-center justify-center opacity-0 transition-opacity group-hover/item:opacity-100 ${isSelected ? "opacity-100" : ""}`}
              onMouseDown={e => handleClipMouseDown(e, "trim-end")}
            >
              <div className="h-8 w-[3px] rounded-full transition-colors" style={{ backgroundColor: barColor }} />
            </div>
          </>
        )}

        {/* Content */}
        <div className="relative flex flex-1 flex-col justify-center overflow-hidden px-2 py-0.5" aria-hidden="true">
          {/* Text clip */}
          {isText && clip.textOverlay && (
            <div className="relative z-10 flex items-center gap-1.5">
              <span className="truncate text-xs font-medium text-pink-200 drop-shadow-sm">
                {clip.textOverlay.text}
              </span>
            </div>
          )}

          {/* Video thumbnails / Image preview */}
          {!isText
            && !isAudio
            && !clip.isAudioDetached
            && media?.status === "ready"
            && (media.type === "video"
              ? (
                  clip.duration * zoomLevel > 60 && (
                    // 単一 video 要素のみ。以前は 60px 毎に <video> を量産していたがメモリ/デコード負荷が高いため廃止
                    <div className="pointer-events-none absolute inset-0 overflow-hidden opacity-25">
                      <video
                        src={media.url}
                        muted
                        playsInline
                        preload="metadata"
                        className="size-full object-cover"
                      />
                    </div>
                  )
                )
              : media.type === "image"
                ? (
                    <div className="pointer-events-none absolute inset-0 opacity-25">
                      {/* eslint-disable-next-line next/no-img-element -- small decorative thumbnail, no optimization needed */}
                      <img src={media.url || "/placeholder.svg"} className="absolute inset-0 size-full object-cover" alt="" />
                    </div>
                  )
                : null)}

          {/* Clip label */}
          {!isText && (
            <div className="relative z-10 flex items-center gap-1.5">
              {/* Premiere-style: small colored dot + label */}
              <div className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: barColor }} />
              <span
                className={`truncate text-xs font-medium drop-shadow-sm ${isAudio ? "text-green-200" : "text-(--text-secondary)"}`}
              >
                {media?.prompt || "Untitled"}
              </span>
            </div>
          )}
        </div>

        {canShowInlineVolume && (
          <div
            className="absolute bottom-1 z-50 flex h-5 items-center rounded-md bg-black/45 px-1.5 backdrop-blur-sm"
            style={volumeSliderStyle}
            onMouseDown={e => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraftVolume(displayedVolume);
              setIsVolumeEditing(true);
            }}
            onClick={e => e.stopPropagation()}
          >
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={displayedVolume}
              aria-label="クリップ音量"
              onChange={(event) => {
                setIsVolumeEditing(true);
                setDraftVolume(Number(event.currentTarget.value));
              }}
              onPointerUp={(event) => {
                event.stopPropagation();
                commitVolume(Number(event.currentTarget.value));
              }}
              onKeyUp={(event) => {
                event.stopPropagation();
                commitVolume(Number(event.currentTarget.value));
              }}
              className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-white/20 [&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
            />
          </div>
        )}
      </div>
    );
  },
);

TimelineClipItem.displayName = "TimelineClipItem";
