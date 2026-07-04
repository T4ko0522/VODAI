// @vitest-environment jsdom
import type * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";
import { Timeline } from "./timeline";

class ResizeObserverMock {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverMock);
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    clearRect: vi.fn(),
    fillText: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    scale: vi.fn(),
  })) as unknown as HTMLCanvasElement["getContext"];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderTimeline(overrides: Partial<React.ComponentProps<typeof Timeline>> = {}) {
  const track = makeTrack({ id: "track-1", name: "Narration", order: 0 });
  const clip = makeClip({ id: "clip-1", trackId: track.id });
  const media = makeMedia({ id: clip.mediaId });

  const props: React.ComponentProps<typeof Timeline> = {
    tracks: [track],
    clips: [clip],
    mediaMap: { [media.id]: media },
    currentTime: 0,
    duration: 10,
    zoomLevel: 40,
    selectedClipIds: [],
    tool: "select",
    isPlaying: false,
    isLooping: false,
    playbackRate: 1,
    isPreviewFullscreen: false,
    onPlaybackRateChange: vi.fn(),
    onTogglePreviewFullscreen: vi.fn(),
    onPlayPause: vi.fn(),
    onToggleLoop: vi.fn(),
    onSeek: vi.fn(),
    onSelectClips: vi.fn(),
    onZoomChange: vi.fn(),
    onClipUpdate: vi.fn(),
    onTrackUpdate: vi.fn(),
    onSplitClip: vi.fn(),
    onDeleteClip: vi.fn(),
    onDuplicateClip: vi.fn(),
    onToolChange: vi.fn(),
    onDragStart: vi.fn(),
    activeTab: "timeline",
    onTabChange: vi.fn(),
    errorCount: 0,
    ...overrides,
  };

  return { props, ...render(<Timeline {...props} />) };
}

describe("Timeline track headers", () => {
  it("トラック名とミュート/ロックボタンを表示する", () => {
    renderTimeline();

    expect(screen.getByText("Narration")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Narration をミュート" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Narration をロック" })).toBeTruthy();
  });

  it("ミュート/ロック操作を onTrackUpdate へ流す", () => {
    const onTrackUpdate = vi.fn();
    renderTimeline({ onTrackUpdate });

    fireEvent.click(screen.getByRole("button", { name: "Narration をミュート" }));
    fireEvent.click(screen.getByRole("button", { name: "Narration をロック" }));

    expect(onTrackUpdate).toHaveBeenCalledWith("track-1", { isMuted: true });
    expect(onTrackUpdate).toHaveBeenCalledWith("track-1", { isLocked: true });
  });

  it("縦スクロールに合わせてトラックヘッダ列を移動する", () => {
    renderTimeline({
      tracks: Array.from({ length: 8 }, (_, i) => makeTrack({ id: `track-${i + 1}`, name: `Track ${i + 1}`, order: i })),
      clips: Array.from({ length: 8 }, (_, i) => makeClip({ id: `clip-${i + 1}`, trackId: `track-${i + 1}` })),
    });

    const scrollContainer = document.querySelector("#timeline-wrapper [class*=\"overflow-y-auto\"]") as HTMLDivElement;
    fireEvent.scroll(scrollContainer, { target: { scrollTop: 120 } });

    expect(screen.getByLabelText("トラックヘッダ").style.transform).toBe("translateY(-120px)");
  });
});
