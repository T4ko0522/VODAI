"use client";

import type * as React from "react";
import { useCallback, useEffect, useRef, useState } from "react";

type UseEditorPlaybackResult = {
  currentTime: number
  isPlaying: boolean
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>
  handleSeek: (time: number) => void
};

function clampTime(time: number, effectiveDuration: number): number {
  return Math.max(0, Math.min(time, effectiveDuration));
}

/** Player からの frameupdate がこの間隔内に届いていれば rAF を抑制する */
const PLAYER_ACTIVE_THRESHOLD_MS = 150;

/**
 * 再生状態と現在時刻を管理するフック。
 * Remotion Player の frameupdate イベントが届く場合はそれを優先し、
 * 届かない場合（Player 未描画等）は rAF フォールバックで時刻を進行させる。
 */
export function useEditorPlayback(effectiveDuration: number): UseEditorPlaybackResult {
  const [currentTimeInternal, setCurrentTimeInternal] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const prevDurationRef = useRef(effectiveDuration);
  const lastPlayerUpdateRef = useRef(0);

  // Player からの更新を追跡するラッパー
  const setCurrentTime: React.Dispatch<React.SetStateAction<number>> = useCallback(
    (action) => {
      lastPlayerUpdateRef.current = performance.now();
      setCurrentTimeInternal(action);
    },
    [],
  );

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(clampTime(time, effectiveDuration));
  }, [effectiveDuration, setCurrentTime]);

  if (prevDurationRef.current !== effectiveDuration) {
    prevDurationRef.current = effectiveDuration;
    setCurrentTimeInternal(prev => clampTime(prev, effectiveDuration));
  }

  // rAF フォールバック: Player が非アクティブなときのみ時刻を進行させる
  useEffect(() => {
    if (!isPlaying)
      return;

    // 再生開始時に Player に起動猶予を与える
    // （Player の frameupdate が届くまで rAF がフライングしないようにする）
    lastPlayerUpdateRef.current = performance.now();

    let rafId: number;
    let lastTimestamp = 0;

    const tick = (timestamp: number) => {
      const playerActive = performance.now() - lastPlayerUpdateRef.current < PLAYER_ACTIVE_THRESHOLD_MS;

      if (!playerActive && lastTimestamp > 0) {
        const dt = (timestamp - lastTimestamp) / 1000;
        setCurrentTimeInternal((prev) => {
          const next = prev + dt;
          return next >= effectiveDuration ? 0 : next;
        });
      }

      lastTimestamp = timestamp;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, effectiveDuration]);

  return {
    currentTime: currentTimeInternal,
    isPlaying,
    setCurrentTime,
    setIsPlaying,
    handleSeek,
  };
}
