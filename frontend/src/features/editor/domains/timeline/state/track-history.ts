// ---------------------------------------------------------------------------
// Diff-based undo/redo pure functions for tracks (§0-H: track-history.ts)
// Pattern mirrors timeline-history.ts
// ---------------------------------------------------------------------------
import type { Track } from "../../../types";

export type TracksDiff = {
  updated: Array<{
    id: string
    before: Track
    after: Track
  }>
};

function cloneTrack(track: Track): Track {
  if (typeof structuredClone === "function")
    return structuredClone(track);
  return JSON.parse(JSON.stringify(track)) as Track;
}

function isSameTrack(a: Track, b: Track): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function buildTracksDiff(prev: Track[], next: Track[]): TracksDiff | null {
  const prevMap = new Map(prev.map(t => [t.id, t]));
  const nextMap = new Map(next.map(t => [t.id, t]));

  const updated: TracksDiff["updated"] = [];

  for (const track of next) {
    const prevTrack = prevMap.get(track.id);
    if (prevTrack && !isSameTrack(prevTrack, track)) {
      updated.push({
        id: track.id,
        before: cloneTrack(prevTrack),
        after: cloneTrack(track),
      });
    }
  }

  if (updated.length === 0)
    return null;

  // Ensure all prev track ids are accounted for (no add/remove in this implementation)
  void nextMap;

  return { updated };
}

export function applyUndoTracksDiff(current: Track[], diff: TracksDiff): Track[] {
  const byId = new Map(current.map(t => [t.id, cloneTrack(t)]));
  for (const changed of diff.updated) {
    byId.set(changed.id, cloneTrack(changed.before));
  }
  return current.map(t => byId.get(t.id) ?? t);
}

export function applyRedoTracksDiff(current: Track[], diff: TracksDiff): Track[] {
  const byId = new Map(current.map(t => [t.id, cloneTrack(t)]));
  for (const changed of diff.updated) {
    byId.set(changed.id, cloneTrack(changed.after));
  }
  return current.map(t => byId.get(t.id) ?? t);
}
