"use client";

import type * as React from "react";
import { useCallback, useRef, useSyncExternalStore } from "react";

function subscribeFullscreenChange(onStoreChange: () => void): () => void {
  document.addEventListener("fullscreenchange", onStoreChange);
  return () => {
    document.removeEventListener("fullscreenchange", onStoreChange);
  };
}

export type UsePreviewFullscreenResult = {
  /** PreviewPlayer のルート要素に渡す ref。この要素をフルスクリーン対象にする */
  containerRef: React.RefObject<HTMLDivElement | null>
  isFullscreen: boolean
  toggleFullscreen: () => void
};

/**
 * プレビュー領域のフルスクリーン制御。
 * トグル操作はタイムラインツールバーなどプレビュー外の UI から呼ばれるため、
 * 対象要素の ref と切替ロジックを PreviewPlayer 本体から分離している。
 */
export function usePreviewFullscreen(): UsePreviewFullscreenResult {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const isFullscreen = useSyncExternalStore(
    subscribeFullscreenChange,
    () => containerRef.current !== null && document.fullscreenElement === containerRef.current,
    () => false,
  );

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container)
      return;

    // ブラウザがユーザー操作起点以外の要求を拒否した場合などに Promise が
    // reject され unhandledrejection になるため、握り潰して UI を維持する
    if (document.fullscreenElement === container) {
      document.exitFullscreen?.().catch(() => {});
      return;
    }
    container.requestFullscreen?.().catch(() => {});
  }, []);

  return { containerRef, isFullscreen, toggleFullscreen };
}
