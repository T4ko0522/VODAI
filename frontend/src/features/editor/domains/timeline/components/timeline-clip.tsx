"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import { memo } from "react";
import { LockIcon, MuteIcon, VolumeIcon } from "../../../shared/components/icons";

/** Premiere-style clip color bar hex */
function getClipBarColor(media: MediaItem | undefined, isText: boolean): string {
  if (isText)
    return "#ec4899"; // pink-500
  if (!media)
    return "#6366f1"; // indigo-500
  switch (media.type) {
    case "video": return "#6366f1"; // indigo-500
    case "audio": return "#22c55e"; // green-500
    case "image": return "#14b8a6"; // teal-500
    default: return "#6366f1";
  }
}

type TimelineClipItemProps = {
  clip: TimelineClip
  media: MediaItem | undefined
  track: Track
  zoomLevel: number
  isSelected: boolean
  tool: "select" | "razor"
  onMouseDown: (e: React.MouseEvent, mode: "move" | "trim-start" | "trim-end") => void
  onToggleMute?: (clipId: string) => void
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
    onToggleMute,
    onMouseDown,
    onContextMenu,
    onKeyDown,
    tabIndex = 0,
  }: TimelineClipItemProps) => {
    const isText = !!clip.textOverlay;
    const isAudio = !isText && media?.type === "audio";
    const isLocked = clip.isLocked || track.isLocked;
    const barColor = getClipBarColor(media, isText);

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
        data-clip-id={clip.id}
        className={`group/item absolute inset-y-1 flex flex-col overflow-hidden rounded-[3px] ${cursorClass} ${bodyBg} ${borderClass} ${lockedClass} transition-[background,box-shadow] duration-100 select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 focus-visible:ring-offset-neutral-900 ${isSelected ? "z-20" : "z-10"}`}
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
              : <VolumeIcon className="size-3 text-neutral-400" />}
          </button>
        )}

        {isLocked && (
          <div className="absolute top-1.5 right-1 z-40 rounded-sm bg-black/60 p-0.5" title="Clip is locked">
            <LockIcon className="size-3 text-neutral-400" />
          </div>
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
              <span className="truncate text-[10px] font-medium text-pink-200 drop-shadow-sm">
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
                  clip.duration * zoomLevel > 60 && (() => {
                    const segmentCount = Math.floor((clip.duration * zoomLevel) / 60);
                    const segments = Array.from({ length: segmentCount }, (_, i) => ({ id: `${clip.id}-seg-${i}`, offset: i * 60 }));
                    return (
                      <div className="pointer-events-none absolute inset-0 flex opacity-25">
                        {segments.map(seg => (
                          <div
                            key={seg.id}
                            className="relative h-full w-[60px] overflow-hidden border-r border-white/5"
                          >
                            <video src={media.url} className="size-full object-cover" />
                          </div>
                        ))}
                      </div>
                    );
                  })()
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
                className={`truncate text-[10px] font-medium drop-shadow-sm ${isAudio ? "text-green-200" : "text-neutral-200"}`}
              >
                {media?.prompt || "Untitled"}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  },
);

TimelineClipItem.displayName = "TimelineClipItem";
