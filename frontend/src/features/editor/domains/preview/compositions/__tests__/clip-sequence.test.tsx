import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ClipSequence } from "../clip-sequence";
import type { MediaItem, TimelineClip, Track } from "../../../../types";

vi.mock("remotion", () => ({
  AbsoluteFill: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="absolute-fill">{children}</div>
  ),
  Audio: (props: Record<string, unknown>) => (
    <div data-testid="audio" {...props} />
  ),
  Img: (props: Record<string, unknown>) => (
    <div data-testid="img" {...props} />
  ),
  OffthreadVideo: (props: Record<string, unknown>) => (
    <div data-testid="offthread-video" {...props} />
  ),
  Sequence: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="sequence">{children}</div>
  ),
}));

function createClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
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

function createTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: "track-1",
    name: "Track 1",
    order: 0,
    isMuted: false,
    isLocked: false,
    ...overrides,
  };
}

function createMedia(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: "media-1",
    name: "video.mp4",
    type: "video",
    url: "https://example.com/video.mp4",
    duration: 10,
    ...overrides,
  };
}

const DEFAULT_FPS = 30;

afterEach(() => {
  cleanup();
});

describe("ClipSequence", () => {
  describe("OffthreadVideo", () => {
    it("speed が playbackRate に渡される", () => {
      const clip = createClip({ speed: 2 });
      const media = createMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={createTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const video = getByTestId("offthread-video");
      expect(video.getAttribute("playbackRate")).toBe("2");
    });

    it("speed のデフォルト値 1 が playbackRate に渡される", () => {
      const clip = createClip({ speed: 1 });
      const media = createMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={createTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const video = getByTestId("offthread-video");
      expect(video.getAttribute("playbackRate")).toBe("1");
    });

    it("volume が OffthreadVideo に渡される", () => {
      const clip = createClip({ volume: 0.5 });
      const media = createMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={createTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const video = getByTestId("offthread-video");
      expect(video.getAttribute("volume")).toBe("0.5");
    });

    it("volume 未指定時はデフォルト値 1 が渡される", () => {
      const clip = createClip({ volume: undefined });
      const media = createMedia();
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={createTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const video = getByTestId("offthread-video");
      expect(video.getAttribute("volume")).toBe("1");
    });
  });

  describe("Audio", () => {
    it("volume が Audio に渡される", () => {
      const clip = createClip({ volume: 0.3 });
      const media = createMedia({ type: "audio", url: "https://example.com/audio.mp3" });
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={createTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const audio = getByTestId("audio");
      expect(audio.getAttribute("volume")).toBe("0.3");
    });

    it("volume 未指定時はデフォルト値 1 が Audio に渡される", () => {
      const clip = createClip({ volume: undefined });
      const media = createMedia({ type: "audio", url: "https://example.com/audio.mp3" });
      const { getByTestId } = render(
        <ClipSequence
          clip={clip}
          track={createTrack()}
          mediaMap={{ [media.id]: media }}
          fps={DEFAULT_FPS}
        />,
      );
      const audio = getByTestId("audio");
      expect(audio.getAttribute("volume")).toBe("1");
    });
  });
});
