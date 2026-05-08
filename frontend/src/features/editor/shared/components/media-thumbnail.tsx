"use client";
import type { MediaItem } from "../../types";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { MusicIcon } from "./icons";

type MediaThumbnailProps = {
  item: MediaItem
  width: number
  height: number
  className?: string
  showDuration?: boolean
  showType?: boolean
  playOnHover?: boolean
  lazy?: boolean
};

/**
 * Performance-optimized media thumbnail with:
 * - Intersection Observer for lazy loading
 * - RAF-throttled hover state
 * - Optimized video playback
 */
export const MediaThumbnail = memo(({
  item,
  width,
  height,
  className = "",
  showDuration = false,
  showType = false,
  playOnHover = true,
  lazy = true,
}: MediaThumbnailProps) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isVisible, setIsVisible] = useState(!lazy);
  const [isHovering, setIsHovering] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);

  // Intersection Observer for lazy loading
  useEffect(() => {
    if (!lazy)
      return;

    const el = containerRef.current;
    if (!el)
      return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "100px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [lazy]);

  // Handle video hover playback
  const handleMouseEnter = useCallback(() => {
    if (!playOnHover)
      return;
    setIsHovering(true);

    if (videoRef.current && item.status === "ready" && item.type === "video") {
      videoRef.current.currentTime = 0;
      videoRef.current.play().catch(() => {});
    }
  }, [playOnHover, item.status, item.type]);

  const handleMouseLeave = useCallback(() => {
    if (!playOnHover)
      return;
    setIsHovering(false);

    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
  }, [playOnHover]);

  const handleLoadedData = useCallback(() => {
    setHasLoaded(true);
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden rounded-sm border border-(--border-default) bg-black ${className}`}
      style={{ width, height }}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      {item.type === "audio"
        ? (
            <div className="flex size-full items-center justify-center bg-(--surface-1) text-(--text-muted)">
              <MusicIcon className="size-6" />
            </div>
          )
        : !isVisible
            ? (
          // Placeholder for lazy loading
                <div className="size-full bg-(--surface-1)" />
              )
            : item.status === "ready"
              ? (
                  <>
                    {item.type === "video"
                      ? (
                          <video
                            ref={videoRef}
                            src={item.url}
                            className={`size-full object-cover transition-opacity duration-200 ${
                              isHovering
                                ? "opacity-100"
                                : "opacity-70"
                            } ${hasLoaded
                              ? ""
                              : "opacity-0"}`}
                            muted
                            loop
                            playsInline
                            preload="metadata"
                            crossOrigin="anonymous"
                            onLoadedData={handleLoadedData}
                          />
                        )
                      : item.type === "image"
                        ? (
                            // eslint-disable-next-line next/no-img-element -- blob/署名URL を使うため next/image 不適
                            <img
                              src={item.url || "/placeholder.svg"}
                              alt={item.prompt || "Media"}
                              className={`size-full object-cover transition-opacity duration-200 ${
                                isHovering
                                  ? "opacity-100"
                                  : "opacity-70"
                              }`}
                              loading="lazy"
                              onLoad={() => setHasLoaded(true)}
                            />
                          )
                        : null}

                    {/* Loading placeholder */}
                    {!hasLoaded && (
                      <div className="absolute inset-0 flex items-center justify-center bg-(--surface-1)">
                        <div className="size-3 animate-spin rounded-full border border-(--border-emphasis) border-t-white" />
                      </div>
                    )}
                  </>
                )
              : (
            // Loading state
                  <div className="flex size-full items-center justify-center bg-(--surface-1)">
                    <div className="size-3 animate-spin rounded-full border border-(--border-emphasis) border-t-white" />
                  </div>
                )}

      {/* Overlays */}
      {showDuration && item.duration > 0 && (
        <div className="absolute bottom-1 left-1 rounded-sm bg-black/70 px-1 font-mono text-[9px] text-white">
          {item.duration.toFixed(1)}
          s
        </div>
      )}

      {showType && (
        <div className="absolute right-1 bottom-1 rounded-sm bg-black/70 px-1 text-[8px] text-white uppercase">
          {item.type}
        </div>
      )}
    </div>
  );
});
MediaThumbnail.displayName = "MediaThumbnail";
