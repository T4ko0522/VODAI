import type { MediaItem, TextOverlayStyle, TimelineClip, Track } from "@/features/editor/types";

export function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip-1",
    mediaId: "media-1",
    trackId: "track-1",
    start: 0,
    duration: 5,
    offset: 0,
    speed: 1,
    ...overrides,
  };
}

export function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: "track-1",
    name: "Track 1",
    order: 0,
    ...overrides,
  };
}

export function makeMedia(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: "media-1",
    type: "video",
    url: "https://example.com/video.mp4",
    duration: 10,
    ...overrides,
  } as MediaItem;
}

export function makeTextOverlay(overrides: Partial<TextOverlayStyle> = {}): TextOverlayStyle {
  return {
    text: "テスト",
    fontSize: 48,
    fontFamily: "Inter, sans-serif",
    fontWeight: "bold",
    color: "#ffffff",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    textAlign: "center",
    position: { x: 50, y: 50 },
    animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
    ...overrides,
  };
}
