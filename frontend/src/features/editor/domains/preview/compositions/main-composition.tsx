import type { MediaItem, TimelineClip, Track } from "../../../types";
import { useMemo } from "react";
import { AbsoluteFill, useVideoConfig } from "remotion";
import { ClipSequence } from "./clip-sequence";

export type MainCompositionProps = {
  clips: TimelineClip[]
  tracks: Track[]
  mediaMap: Record<string, MediaItem>
};

export const MainComposition: React.FC<MainCompositionProps> = ({ clips, tracks, mediaMap }) => {
  const { fps } = useVideoConfig();

  // Sort tracks by order ascending: lower order (V1) renders first (background).
  // Higher order (V2, V3…) renders last (foreground / on top).
  const sortedTracks = [...tracks].sort((a, b) => a.order - b.order);

  // Solo: derive visible tracks without extra state
  const hasSolo = sortedTracks.some(t => t.isSolo);
  const visibleTracks = hasSolo ? sortedTracks.filter(t => t.isSolo) : sortedTracks;

  const clipsByTrackId = useMemo(() => {
    const map: Record<string, TimelineClip[]> = {};
    for (const clip of clips) {
      (map[clip.trackId] ??= []).push(clip);
    }
    return map;
  }, [clips]);

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {visibleTracks.map(track =>
        (clipsByTrackId[track.id] ?? []).map(clip => (
          <ClipSequence key={clip.id} clip={clip} track={track} mediaMap={mediaMap} fps={fps} />
        )),
      )}
    </AbsoluteFill>
  );
};
