// @vitest-environment jsdom
/* eslint-disable next/no-img-element */
import type { MediaItem, TimelineClip, Track } from "../../../types";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClipSequence } from "./clip-sequence";

// Mock remotion before importing component
vi.mock("remotion", () => ({
  AbsoluteFill: ({ children }: { children: React.ReactNode }) => <div data-testid="absolute-fill">{children}</div>,
  Audio: (props: Record<string, unknown>) => <audio data-testid="audio" {...props} />,
  Freeze: ({ frame, children }: { frame: number, children: React.ReactNode }) => (
    <div data-testid="freeze" data-frame={frame}>{children}</div>
  ),
  Img: (props: Record<string, unknown>) => <img data-testid="img" {...props} />,
  OffthreadVideo: (props: Record<string, unknown>) => <video data-testid="offthread-video" {...props} />,
  Sequence: ({ children }: { children: React.ReactNode }) => <div data-testid="sequence">{children}</div>,
}));

afterEach(() => {
  cleanup();
});

const baseTrack: Track = { id: "track-1", name: "Track 1", order: 0 };

const videoMedia: MediaItem = {
  id: "media-1",
  url: "https://example.com/video.mp4",
  prompt: "test video",
  duration: 10,
  aspectRatio: "16:9",
  status: "ready",
  type: "video",
};

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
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

describe("ClipSequence", () => {
  it("renders video without Freeze when freezeAt is not set", () => {
    const clip = makeClip();
    const { container } = render(
      <ClipSequence
        clip={clip}
        track={baseTrack}
        mediaMap={{ "media-1": videoMedia }}
        fps={30}
      />,
    );
    expect(container.querySelector("[data-testid='offthread-video']")).toBeTruthy();
    expect(container.querySelector("[data-testid='freeze']")).toBeNull();
  });

  it("renders video wrapped in Freeze when freezeAt is set", () => {
    const clip = makeClip({ freezeAt: 2.5 });
    const { container } = render(
      <ClipSequence
        clip={clip}
        track={baseTrack}
        mediaMap={{ "media-1": videoMedia }}
        fps={30}
      />,
    );
    const freeze = container.querySelector("[data-testid='freeze']");
    expect(freeze).toBeTruthy();
    expect(freeze?.getAttribute("data-frame")).toBe("75"); // 2.5 * 30
    expect(freeze?.querySelector("[data-testid='offthread-video']")).toBeTruthy();
  });

  it("renders video wrapped in Freeze when freezeAt is 0", () => {
    const clip = makeClip({ freezeAt: 0 });
    const { container } = render(
      <ClipSequence
        clip={clip}
        track={baseTrack}
        mediaMap={{ "media-1": videoMedia }}
        fps={30}
      />,
    );
    const freeze = container.querySelector("[data-testid='freeze']");
    expect(freeze).toBeTruthy();
    expect(freeze?.getAttribute("data-frame")).toBe("0");
  });
});
