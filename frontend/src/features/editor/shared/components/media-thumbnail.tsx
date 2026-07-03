"use client";
import type { MediaItem } from "../../types";
import { AlertCircle } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { getMediaUrl } from "../../services/artifact-storage";
import { MusicIcon } from "./icons";

const MAX_AUTO_RETRY = 1;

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
  const [retrySrc, setRetrySrc] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // 再取得した署名 URL が現行 src と同一文字列だと属性が変化せず再ロードが走らない。
  // 署名 URL にクエリパラメータを足すと S3 の署名検証が壊れるため cache-bust クエリは
  // 使えず、代わりにこのカウンタを <video>/<img> の key に含めて再マウントで再ロードさせる。
  const [reloadNonce, setReloadNonce] = useState(0);
  const retryCountRef = useRef(0);

  // item.url が変わった（例: パネルの「取得再試行」で署名 URL が更新された）場合は
  // ローカルのエラー/リトライ状態をリセットする。useEffect ではなくレンダー中の
  // 値比較で行い、setState 連鎖を避ける（frontend.md の「派生 state を持たない」方針）。
  const [prevUrl, setPrevUrl] = useState(item.url);
  if (prevUrl !== item.url) {
    setPrevUrl(item.url);
    setRetrySrc(null);
    setLoadFailed(false);
    setHasLoaded(false);
    setReloadNonce(n => n + 1);
    retryCountRef.current = 0;
  }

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

  // <video>/<img> の src が読み込みに失敗した際のハンドラ。
  // objectKey があれば署名 URL を 1 回だけ再取得して src を差し替える。
  // 再取得できない、または再取得後も失敗した場合は明示的なエラー表示にする。
  const handleMediaError = useCallback(() => {
    if (retryCountRef.current < MAX_AUTO_RETRY && item.objectKey) {
      retryCountRef.current += 1;
      const objectKey = item.objectKey;
      getMediaUrl(objectKey)
        .then((url) => {
          setHasLoaded(false);
          setRetrySrc(url);
          // 再取得 URL がキャッシュ (artifact-storage の TTL 再利用) で現行 src と
          // 同一になるケースでも再ロードさせるため、key を変えて再マウントする。
          setReloadNonce(n => n + 1);
        })
        .catch((error: unknown) => {
          console.error(`[media-thumbnail] ${objectKey} の再取得に失敗しました`, error);
          setLoadFailed(true);
        });
      return;
    }
    setLoadFailed(true);
  }, [item.objectKey]);

  const isErrored = loadFailed || item.status === "error";
  const mediaSrc = retrySrc ?? item.url;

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
            : item.status === "ready" && !isErrored
              ? (
                  <>
                    {item.type === "video"
                      ? (
                          <video
                            key={reloadNonce}
                            ref={videoRef}
                            src={mediaSrc}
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
                            onError={handleMediaError}
                          />
                        )
                      : item.type === "image"
                        ? (
                            // eslint-disable-next-line next/no-img-element -- blob/署名URL を使うため next/image 不適
                            <img
                              key={reloadNonce}
                              src={mediaSrc || "/placeholder.svg"}
                              alt={item.prompt || "Media"}
                              className={`size-full object-cover transition-opacity duration-200 ${
                                isHovering
                                  ? "opacity-100"
                                  : "opacity-70"
                              }`}
                              loading="lazy"
                              onLoad={() => setHasLoaded(true)}
                              onError={handleMediaError}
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
              : isErrored
                ? (
                    <div className="flex size-full flex-col items-center justify-center gap-1 bg-(--surface-1) text-red-400">
                      <AlertCircle className="size-4" aria-hidden />
                      {/* サムネイル内の高密度表示のため text-base まで上げず text-xs に留める */}
                      <span className="text-xs">読み込み失敗</span>
                    </div>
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
