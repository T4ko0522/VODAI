"use client";

import type * as React from "react";
import { useCallback, useState } from "react";

type UseEditorPlaybackResult = {
  currentTime: number
  isPlaying: boolean
  setCurrentTime: React.Dispatch<React.SetStateAction<number>>
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>
  handleSeek: (time: number) => void
};

export function useEditorPlayback(effectiveDuration: number): UseEditorPlaybackResult {
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(Math.max(0, Math.min(time, effectiveDuration)));
  }, [effectiveDuration]);

  return {
    currentTime,
    isPlaying,
    setCurrentTime,
    setIsPlaying,
    handleSeek,
  };
}
