"use client";

import type * as React from "react";
import type { TimelineClip } from "../types";
import { memo, useRef } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Grid3x3Icon, MaximizeIcon, PlayIcon, VideoIcon } from "./icons";

export type PreviewPlayerProps = {
  isPlaying: boolean
  timelineClips: TimelineClip[]
  playerZoom: number
  isSafeGuidesVisible: boolean
  onPlay: () => void
  onTogglePlay: () => void
  onZoomReset: () => void
  onToggleSafeGuides: () => void
  onToggleCinemaMode: () => void
};

/**
 * Preview area UI only. Playback is handled by Remotion preview system
 * (mount Remotion's preview into the container ref or as children).
 */
export const PreviewPlayer = memo(({
  isPlaying,
  playerZoom,
  isSafeGuidesVisible,
  timelineClips,
  onPlay,
  onTogglePlay,
  onZoomReset,
  onToggleSafeGuides,
  onToggleCinemaMode,
}: PreviewPlayerProps) => {
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const hasClips = timelineClips.length > 0;

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className="relative flex min-h-[200px] w-full flex-1 items-center justify-center overflow-hidden bg-(--surface-1) p-4"
        role="region"
        aria-label="Video preview player"
        aria-description="Preview area for Remotion playback"
      >
        {isSafeGuidesVisible && (
          <div
            className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center"
            style={{ transform: `scale(${playerZoom})` }}
          >
            <div className="absolute aspect-video size-[90%] border border-dashed border-white/20" />
            <div className="absolute aspect-video size-[80%] border border-cyan-500/30" />
          </div>
        )}

        <div className="absolute top-3 right-3 z-50 flex items-center gap-1.5 rounded-lg border border-white/6 bg-black/70 p-1 backdrop-blur-sm">
          <div className="h-4 w-px bg-white/10" />
          <button
            type="button"
            onClick={onZoomReset}
            className="rounded-sm px-2 py-1 text-[10px] text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
          >
            Fit
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleSafeGuides}
                className={`rounded-sm p-1.5 transition-colors ${isSafeGuidesVisible ? "bg-(--accent-muted) text-(--accent-text)" : "text-(--text-secondary) hover:bg-white/10 hover:text-(--text-primary)"}`}
                aria-label={isSafeGuidesVisible ? "Hide safe guides" : "Show safe guides"}
              >
                <Grid3x3Icon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Safe area guides
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleCinemaMode}
                className="rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
                aria-label="Cinema mode"
              >
                <MaximizeIcon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Cinema mode
            </TooltipContent>
          </Tooltip>
        </div>

        <div
          ref={previewContainerRef}
          className="relative flex aspect-video max-h-full w-full items-center justify-center overflow-hidden rounded-sm border border-white/4 bg-black shadow-2xl"
          style={{ transform: `scale(${playerZoom})` }}
        >
          {!hasClips && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center text-(--text-tertiary)">
              <VideoIcon className="mb-4 size-16 opacity-20" />
              <p className="text-sm font-medium text-(--text-secondary)">No clips in timeline</p>
              <p className="mt-1 text-xs text-(--text-muted)">Add media or generate content to preview</p>
            </div>
          )}

          {hasClips && (
            <>
              {/* Remotion preview mounts here or is passed as children */}
              <button
                type="button"
                className="absolute inset-0 flex size-full cursor-default items-center justify-center bg-black"
                onClick={onTogglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
              >
                {/* Placeholder until Remotion preview is integrated */}
              </button>

              {!isPlaying && (
                <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
                  <div
                    className="pointer-events-auto flex size-14 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/10 backdrop-blur-sm transition-all hover:scale-105 hover:bg-white/15"
                    onClick={onPlay}
                    onKeyDown={e => e.key === "Enter" && onPlay()}
                    role="button"
                    tabIndex={0}
                    aria-label="Play"
                  >
                    <PlayIcon className="ml-0.5 size-5 text-white" />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
});

PreviewPlayer.displayName = "PreviewPlayer";

export default PreviewPlayer;
