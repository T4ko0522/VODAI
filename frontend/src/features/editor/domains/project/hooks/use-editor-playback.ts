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

export function useEditorPlayback(effectiveDuration: number): UseEditorPlaybackResult {
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const lastTickRef = useRef<number | null>(null);

  const prevDurationRef = useRef(effectiveDuration);

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(clampTime(time, effectiveDuration));
  }, [effectiveDuration]);

  if (prevDurationRef.current !== effectiveDuration) {
    prevDurationRef.current = effectiveDuration;
    setCurrentTime(prev => clampTime(prev, effectiveDuration));
  }

  useEffect(() => {
    if (!isPlaying)
      return;

    let rafId = 0;
    const tick = (now: number) => {
      const lastTick = lastTickRef.current;
      lastTickRef.current = now;

      if (lastTick !== null) {
        const deltaSeconds = Math.max(0, (now - lastTick) / 1000);
        setCurrentTime((prev) => {
          const next = prev + deltaSeconds;
          if (next >= effectiveDuration) {
            setIsPlaying(false);
            return effectiveDuration;
          }
          return next;
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      lastTickRef.current = null;
    };
  }, [effectiveDuration, isPlaying]);

  return {
    currentTime,
    isPlaying,
    setCurrentTime,
    setIsPlaying,
    handleSeek,
  };
}
