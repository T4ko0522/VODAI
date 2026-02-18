"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../types";
import Image from "next/image";
import { memo } from "react";
import { LockIcon } from "./icons";

type TimelineClipItemProps = {
  clip: TimelineClip
  media: MediaItem | undefined
  track: Track
  zoomLevel: number
  isSelected: boolean
  tool: "select" | "razor"
  onMouseDown: (e: React.MouseEvent, mode: "move" | "trim-start" | "trim-end") => void
  onContextMenu: (e: React.MouseEvent) => void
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
    onMouseDown,
    onContextMenu,
    onKeyDown,
    tabIndex = 0,
  }: TimelineClipItemProps) => {
    const isAudio = track.type === "audio";
    const isText = track.type === "text";
    const isLocked = clip.isLocked || track.isLocked;

    const handleClipMouseDown = (e: React.MouseEvent, mode: "move" | "trim-start" | "trim-end") => {
      if (!isLocked) {
        onMouseDown(e, mode);
      }
    };

    const baseColor = isText ? "bg-purple-900/40" : isAudio ? "bg-emerald-900/40" : "bg-[var(--surface-2)]";
    const hoverColor = isText
      ? "hover:bg-purple-900/60"
      : isAudio
        ? "hover:bg-emerald-900/60"
        : "hover:bg-[var(--surface-3)]";
    const cursorClass = isLocked ? "cursor-not-allowed" : tool === "razor" ? "cursor-crosshair" : "cursor-pointer";

    const selectedClass = isSelected
      ? isText
        ? "bg-purple-900/60 border-purple-400 z-20 ring-1 ring-purple-400 shadow-md"
        : isAudio
          ? "bg-emerald-900/60 border-emerald-400 z-20 ring-1 ring-emerald-400 shadow-md"
          : "bg-[var(--surface-3)] border-[var(--tertiary)] z-20 ring-1 ring-[var(--tertiary)] shadow-md"
      : `${baseColor} ${hoverColor} border-transparent hover:border-[var(--border-emphasis)] z-10`;

    const lockedClass = isLocked ? "opacity-60 grayscale-[30%]" : "";

    const borderClass = "border";
    const verticalPos = isText ? "top-1 bottom-1" : isAudio ? "top-1 bottom-1" : "top-0 bottom-0";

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
        className={`absolute ${verticalPos} overflow-visible rounded-md ${cursorClass} flex flex-col ${borderClass} group/item transition-colors select-none ${selectedClass} ${lockedClass} focus:outline-none focus-visible:ring-2 focus-visible:ring-(--tertiary) focus-visible:ring-offset-1 focus-visible:ring-offset-(--surface-0)`}
        style={{
          left: `${clip.start * zoomLevel}px`,
          width: `${clip.duration * zoomLevel}px`,
          opacity: track.isMuted ? 0.5 : undefined,
        }}
        onMouseDown={e => handleClipMouseDown(e, "move")}
        onContextMenu={onContextMenu}
      >
        {isLocked && (
          <div className="absolute top-1 right-1 z-40 rounded-sm bg-black/60 p-0.5" title="Clip is locked">
            <LockIcon className="size-3 text-(--text-muted)" />
          </div>
        )}

        {clip.fadeIn && clip.fadeIn > 0 && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0 z-20"
            style={{ width: `${clip.fadeIn * zoomLevel}px` }}
          >
            <div className="absolute inset-0 bg-linear-to-r from-black/60 to-transparent" />
            <svg className="absolute inset-0 size-full" preserveAspectRatio="none">
              <polygon points="0,100% 100%,0 100%,100%" fill="white" fillOpacity="0.1" />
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
              <polygon points="0,0 100%,100% 0,100%" fill="white" fillOpacity="0.1" />
            </svg>
          </div>
        )}

        {clip.transition && clip.transition.type !== "none" && (
          <div
            className="pointer-events-none absolute inset-y-0 left-0 z-30 flex items-center justify-start border-r border-white/20 bg-linear-to-r from-white/30 to-transparent pl-1"
            style={{ width: `${clip.transition.duration * zoomLevel}px` }}
            aria-hidden="true"
          >
            <div className="w-full origin-left translate-y-4 -rotate-90 truncate text-[9px] font-bold text-white/80">
              {clip.transition.type.replace("-", " ")}
            </div>
          </div>
        )}

        {!isLocked && (
          <>
            <div
              role="slider"
              aria-label="Trim start"
              aria-valuemin={0}
              aria-valuemax={clip.start + clip.duration}
              aria-valuenow={clip.start}
              className={`group/handle absolute inset-y-0 -left-3 z-30 flex w-6 cursor-ew-resize items-center justify-center opacity-0 group-hover/item:opacity-100 ${isSelected && "opacity-100"}`}
              onMouseDown={e => handleClipMouseDown(e, "trim-start")}
            >
              <div className="h-6 w-1 rounded-full bg-white shadow-sm transition-transform group-hover/handle:scale-110"></div>
            </div>

            <div
              role="slider"
              aria-label="Trim end"
              aria-valuemin={clip.start}
              aria-valuemax={clip.start + clip.duration + 10}
              aria-valuenow={clip.start + clip.duration}
              className={`group/handle absolute inset-y-0 -right-3 z-30 flex w-6 cursor-ew-resize items-center justify-center opacity-0 group-hover/item:opacity-100 ${isSelected && "opacity-100"}`}
              onMouseDown={e => handleClipMouseDown(e, "trim-end")}
            >
              <div className="h-6 w-1 rounded-full bg-white shadow-sm transition-transform group-hover/handle:scale-110"></div>
            </div>
          </>
        )}

        <div className="relative flex flex-1 flex-col justify-center overflow-hidden px-2 py-1" aria-hidden="true">
          {isText && clip.textOverlay && (
            <div className="relative z-10 flex items-center gap-2">
              <span className="truncate text-[10px] font-medium text-purple-100 drop-shadow-md">
                {clip.textOverlay.text}
              </span>
            </div>
          )}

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
                      <div className="pointer-events-none absolute inset-0 flex opacity-20">
                        {segments.map(seg => (
                          <div
                            key={seg.id}
                            className="relative h-full w-[60px] overflow-hidden border-r border-(--border-subtle)"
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
                    <div className="pointer-events-none absolute inset-0 opacity-30">
                      <Image src={media.url || "/placeholder.svg"} fill className="object-cover" alt="" sizes="(max-width: 60px) 60px" />
                    </div>
                  )
                : null)}

          {!isText && (
            <div className="relative z-10 flex items-center gap-2">
              <span
                className={`truncate text-[10px] font-medium drop-shadow-md ${isAudio ? "text-emerald-100" : "text-(--text-primary)"}`}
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
