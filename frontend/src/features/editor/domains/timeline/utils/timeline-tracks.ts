import type { MediaItem, TimelineClip, Track } from "../../../types";

export const TIMELINE_TRACK_HEIGHT = 80;

export function getDefaultTextTrackId(tracks: Track[]): string {
  const defaultTrack = tracks[0];
  if (defaultTrack && !defaultTrack.isLocked)
    return defaultTrack.id;

  return tracks.find(track => !track.isLocked)?.id ?? defaultTrack?.id ?? "v1";
}

export function getDefaultTrackIdForMediaItem(_item: MediaItem, tracks: Track[]): string {
  // ⑭仕様は音声配置先を定めないため、audio も video/image と同じ行に置き、重なりは resolveTrackOverlaps に任せる。
  const defaultTrack = tracks[1] ?? tracks[0];
  if (defaultTrack && !defaultTrack.isLocked)
    return defaultTrack.id;

  return tracks.find(track => !track.isLocked)?.id ?? defaultTrack?.id ?? "v1";
}

export function getVisibleTrackCount(clips: TimelineClip[], tracks: Track[]): number {
  if (tracks.length === 0)
    return 0;

  const trackIndexById = new Map(tracks.map((track, index) => [track.id, index]));
  const lastUsedIndex = clips.reduce((maxIndex, clip) => {
    const trackIndex = trackIndexById.get(clip.trackId);
    return trackIndex == null ? maxIndex : Math.max(maxIndex, trackIndex);
  }, -1);

  const usedTrackCount = lastUsedIndex + 1;
  const minimumTrackCount = 2;
  const trailingEmptyTrackCount = 1;

  return Math.min(tracks.length, Math.max(minimumTrackCount, usedTrackCount) + trailingEmptyTrackCount);
}

export function getVisibleTracks(clips: TimelineClip[], tracks: Track[]): Track[] {
  return tracks.slice(0, getVisibleTrackCount(clips, tracks));
}
