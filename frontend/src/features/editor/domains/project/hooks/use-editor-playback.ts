"use client";

import type * as React from "react";
import { useCallback, useRef, useState } from "react";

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

/**
 * 再生状態と現在時刻を管理するフック。
 * 時刻の進行は Remotion Player の frameupdate イベントが担当する。
 * このフック自体は rAF ティックを持たない（二重更新を防止）。
 */
export function useEditorPlayback(effectiveDuration: number): UseEditorPlaybackResult {
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const prevDurationRef = useRef(effectiveDuration);

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(clampTime(time, effectiveDuration));
  }, [effectiveDuration]);

  if (prevDurationRef.current !== effectiveDuration) {
    prevDurationRef.current = effectiveDuration;
    setCurrentTime(prev => clampTime(prev, effectiveDuration));
  }

  return {
    currentTime,
    isPlaying,
    setCurrentTime,
    setIsPlaying,
    handleSeek,
  };
}
