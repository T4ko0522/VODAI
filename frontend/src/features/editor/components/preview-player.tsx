"use client";

import type * as React from "react";
import type { ClipEffects, MediaItem, TimelineClip } from "../types";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ChevronDownIcon, Grid3x3Icon, ImageIcon, MaximizeIcon, PlayIcon, VideoIcon } from "./icons";
import { TextOverlayPreview } from "./text-overlay-preview";

function effectsToCSSFilter(effects?: ClipEffects): string {
  if (!effects)
    return "none";

  const filters: string[] = [];

  if (effects.brightness !== 0) {
    filters.push(`brightness(${1 + effects.brightness / 100})`);
  }
  if (effects.contrast !== 0) {
    filters.push(`contrast(${1 + effects.contrast / 100})`);
  }
  if (effects.saturation !== 0) {
    filters.push(`saturate(${1 + effects.saturation / 100})`);
  }
  if (effects.hue !== 0) {
    filters.push(`hue-rotate(${effects.hue}deg)`);
  }
  if (effects.blur > 0) {
    filters.push(`blur(${effects.blur}px)`);
  }

  return filters.length > 0 ? filters.join(" ") : "none";
}

export type PreviewPlayerProps = {
  currentTime: number
  videoRefA: React.RefObject<HTMLVideoElement | null>
  videoRefB: React.RefObject<HTMLVideoElement | null>
  whiteOverlayRef: React.RefObject<HTMLDivElement | null>
  previewVideoRef: React.RefObject<HTMLVideoElement | null>
  duration: number
  isPlaying: boolean
  isCinemaMode: boolean
  timelineClips: TimelineClip[]
  mediaMap: Record<string, MediaItem>
  playerZoom: number
  isSafeGuidesVisible: boolean
  activeClip?: TimelineClip | null
  textClips?: TimelineClip[]
  onPlay: () => void
  onSeek: (time: number) => void
  onTogglePlay: () => void
  onZoomReset: () => void
  onZoomChange: (zoom: number) => void
  onToggleSafeGuides: () => void
  onToggleCinemaMode: () => void
};

export const PreviewPlayer = memo(({
  currentTime,
  videoRefA,
  videoRefB,
  whiteOverlayRef,
  previewVideoRef: _previewVideoRef, // FIXME: unused
  isPlaying,
  duration: _duration, // FIXME: unused
  isCinemaMode: _isCinemaMode, // FIXME: unused
  playerZoom,
  isSafeGuidesVisible,
  timelineClips,
  activeClip,
  textClips = [],
  onPlay,
  onTogglePlay,
  onZoomReset,
  mediaMap: _mediaMap, // FIXME: unused
  onZoomChange: _onZoomChange, // FIXME: unused
  onToggleSafeGuides,
  onToggleCinemaMode,
}: PreviewPlayerProps) => {
  const [isSavingFrame, setIsSavingFrame] = useState(false);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [containerSize, setContainerSize] = useState({ width: 1920, height: 1080 });

  useEffect(() => {
    const updateSize = () => {
      if (previewContainerRef.current) {
        const rect = previewContainerRef.current.getBoundingClientRect();
        setContainerSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  const cssFilter = effectsToCSSFilter(activeClip?.effects);
  const clipOpacity = activeClip?.effects?.opacity ?? 100;

  const handleSaveFrame = useCallback(
    async (format: "png" | "jpeg" | "webp" = "png", quality = 0.95) => {
      if (isSavingFrame)
        return;
      setIsSavingFrame(true);

      try {
        let videoElement: HTMLVideoElement | null = null;

        if (videoRefA?.current && Number.parseFloat(videoRefA.current.style.opacity || "1") > 0) {
          videoElement = videoRefA.current;
        }
        else if (videoRefB?.current) {
          videoElement = videoRefB.current;
        }

        if (!videoElement || videoElement.readyState < 2) {
          console.warn("No video element ready for frame capture");
          return;
        }

        const width = videoElement.videoWidth || 1920;
        const height = videoElement.videoHeight || 1080;

        let imageBitmap: ImageBitmap | null = null;
        try {
          imageBitmap = await createImageBitmap(videoElement, {
            premultiplyAlpha: "none",
            colorSpaceConversion: "none",
          });
        }
        catch {}

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext("2d", {
          alpha: false,
          desynchronized: true,
          willReadFrequently: false,
        });

        if (!ctx) {
          console.error("Failed to get canvas context");
          return;
        }

        ctx.imageSmoothingEnabled = false;

        if (cssFilter !== "none") {
          ctx.filter = cssFilter;
        }
        if (clipOpacity < 100) {
          ctx.globalAlpha = clipOpacity / 100;
        }

        if (imageBitmap) {
          ctx.drawImage(imageBitmap, 0, 0, width, height);
          imageBitmap.close();
        }
        else {
          ctx.drawImage(videoElement, 0, 0, width, height);
        }

        const timecode = formatTimecodeForFilename(currentTime);
        const extension = format === "jpeg" ? "jpg" : format;
        const filename = `frame_${timecode}_${width}x${height}.${extension}`;

        const mimeType = format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
        const blobQuality = format === "png" ? undefined : quality;

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              console.error("Failed to create image blob");
              return;
            }

            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
          },
          mimeType,
          blobQuality,
        );
      }
      finally {
        setIsSavingFrame(false);
      }
    },
    [currentTime, videoRefA, videoRefB, isSavingFrame, cssFilter, clipOpacity],
  );

  const hasClips = timelineClips.length > 0;

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className="relative flex min-h-[200px] w-full flex-1 items-center justify-center overflow-hidden bg-(--surface-1) p-4"
        role="region"
        aria-label="Video preview player"
        aria-description="Preview area for video playback and frame capture"
      >
        {isSafeGuidesVisible && (
          <div
            className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center"
            style={{ transform: `scale(${playerZoom})` }}
          >
            <div className="absolute aspect-video size-[90%] border border-dashed border-white/20"></div>
            <div className="absolute aspect-video size-[80%] border border-cyan-500/30"></div>
          </div>
        )}

        <div className="absolute top-3 right-3 z-50 flex items-center gap-1.5 rounded-lg border border-white/6 bg-black/70 p-1 backdrop-blur-sm">
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button
                    className={`flex items-center gap-0.5 rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary) ${isSavingFrame ? "opacity-50" : ""}`}
                    disabled={isSavingFrame}
                  >
                    <ImageIcon className="size-3.5" />
                    <ChevronDownIcon className="size-2.5" />
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Save Frame (F)
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="min-w-[160px]">
              <DropdownMenuLabel className="text-xs text-(--text-secondary)">Export Format</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleSaveFrame("png")} className="text-xs">
                <span className="flex-1">PNG (Lossless)</span>
                <span className="text-(--text-tertiary)">Best Quality</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleSaveFrame("jpeg", 0.95)} className="text-xs">
                <span className="flex-1">JPEG (95%)</span>
                <span className="text-(--text-tertiary)">Smaller File</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => handleSaveFrame("webp", 0.95)} className="text-xs">
                <span className="flex-1">WebP (95%)</span>
                <span className="text-(--text-tertiary)">Modern Format</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => handleSaveFrame("jpeg", 1.0)} className="text-xs">
                <span className="flex-1">JPEG (100%)</span>
                <span className="text-(--text-tertiary)">Max JPEG</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="h-4 w-px bg-white/10" />
          <button
            onClick={onZoomReset}
            className="rounded-sm px-2 py-1 text-[10px] text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
          >
            Fit
          </button>
          <button
            onClick={onToggleSafeGuides}
            className={`rounded-sm p-1.5 transition-colors ${isSafeGuidesVisible ? "bg-(--accent-muted) text-(--accent-text)" : "text-(--text-secondary) hover:bg-white/10 hover:text-(--text-primary)"}`}
          >
            <Grid3x3Icon className="size-3.5" />
          </button>
          <button
            onClick={onToggleCinemaMode}
            className="rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
          >
            <MaximizeIcon className="size-3.5" />
          </button>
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
              <video
                ref={videoRefA as React.RefObject<HTMLVideoElement>}
                className="absolute inset-0 size-full bg-black object-contain transition-transform"
                crossOrigin="anonymous"
                onClick={onTogglePlay}
                style={{
                  filter: cssFilter,
                  opacity: clipOpacity / 100,
                }}
              />
              <video
                ref={videoRefB as React.RefObject<HTMLVideoElement>}
                className="absolute inset-0 size-full bg-black object-contain opacity-0 transition-transform"
                crossOrigin="anonymous"
                onClick={onTogglePlay}
                style={{
                  filter: cssFilter,
                }}
              />

              <div
                ref={whiteOverlayRef as React.RefObject<HTMLDivElement>}
                className="pointer-events-none absolute inset-0 z-20 bg-white"
                style={{ opacity: 0 }}
              />

              {textClips.length > 0 && (
                <TextOverlayPreview
                  clips={textClips}
                  currentTime={currentTime}
                  containerWidth={containerSize.width}
                  containerHeight={containerSize.height}
                />
              )}

              {!isPlaying && (
                <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
                  <div
                    className="pointer-events-auto flex size-14 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/10 backdrop-blur-sm transition-all hover:scale-105 hover:bg-white/15"
                    onClick={onPlay}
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

function formatTimecodeForFilename(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${mins.toString().padStart(2, "0")}-${secs.toString().padStart(2, "0")}-${ms.toString().padStart(3, "0")}`;
}

export default PreviewPlayer;
