import type { MediaItem, TimelineClip, Track } from "../types";
import { useMemo } from "react";
import { AbsoluteFill, useVideoConfig } from "remotion";
import { ClipSequence } from "./clip-sequence";

export type MainCompositionProps = {
  clips: TimelineClip[]
  tracks: Track[]
  mediaMap: Record<string, MediaItem>
};

const TRACK_TYPE_ORDER: Record<string, number> = { audio: 0, video: 1, text: 2 };

export const MainComposition: React.FC<MainCompositionProps> = ({ clips, tracks, mediaMap }) => {
  const { fps } = useVideoConfig();

  // Sort tracks: audio first (background), then video, then text (foreground)
  const sortedTracks = [...tracks].sort(
    (a, b) => (TRACK_TYPE_ORDER[a.type] ?? 1) - (TRACK_TYPE_ORDER[b.type] ?? 1),
  );

  const clipsByTrackId = useMemo(() => {
    const map: Record<string, TimelineClip[]> = {};
    for (const clip of clips) {
      (map[clip.trackId] ??= []).push(clip);
    }
    return map;
  }, [clips]);

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {sortedTracks.map(track =>
        (clipsByTrackId[track.id] ?? []).map(clip => (
          <ClipSequence key={clip.id} clip={clip} track={track} mediaMap={mediaMap} fps={fps} />
        )),
      )}
    </AbsoluteFill>
  );
};
