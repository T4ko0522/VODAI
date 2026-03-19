// @vitest-environment jsdom
import type { MediaItem, TimelineClip, Track } from "../../../types";
import { cleanup, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InspectorPanel } from "./inspector-panel";

afterEach(() => {
  cleanup();
});

const track: Track = { id: "track-1", name: "Track 1", order: 0 };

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
    start: 2,
    duration: 5,
    offset: 1,
    speed: 1,
    ...overrides,
  };
}

function renderInspector(
  clipOverrides: Partial<TimelineClip> = {},
  props: {
    media?: MediaItem
    onUpdateClip?: ReturnType<typeof vi.fn>
    currentTime?: number
  } = {},
) {
  const clip = makeClip(clipOverrides);
  const onUpdateClip = props.onUpdateClip ?? vi.fn();
  return {
    clip,
    onUpdateClip,
    ...render(
      <InspectorPanel
        onClose={vi.fn()}
        selectedClipId="clip-1"
        clips={[clip]}
        mediaMap={{ "media-1": props.media ?? videoMedia }}
        tracks={[track]}
        onUpdateClip={onUpdateClip}
        currentTime={props.currentTime ?? 3}
      />,
    ),
  };
}

describe("InspectorPanel - Freeze Frame", () => {
  it("shows Freeze Frame section for video clips", () => {
    const { container } = renderInspector();
    const spans = container.querySelectorAll("span");
    const hasFreezeFrame = Array.from(spans).some(
      el => el.textContent?.trim() === "Freeze Frame",
    );
    expect(hasFreezeFrame).toBe(true);
  });

  it("does not show Freeze Frame section for audio clips", () => {
    const audioMedia: MediaItem = { ...videoMedia, type: "audio" };
    const { container } = renderInspector({}, { media: audioMedia });
    const spans = container.querySelectorAll("span");
    const hasFreezeFrame = Array.from(spans).some(
      el => el.textContent?.trim() === "Freeze Frame",
    );
    expect(hasFreezeFrame).toBe(false);
  });

  it("enables freeze when toggle is clicked", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    const { container } = renderInspector({}, { onUpdateClip });

    const toggle = container.querySelector("[aria-label='Toggle freeze frame']") as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    await user.click(toggle);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { freezeAt: 1 }); // clip.offset
  });

  it("disables freeze when toggle is clicked while enabled", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    const { container } = renderInspector({ freezeAt: 3 }, { onUpdateClip });

    const toggle = container.querySelector("[aria-label='Toggle freeze frame']") as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    await user.click(toggle);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { freezeAt: undefined });
  });

  it("shows capture button when freeze is enabled", () => {
    const { container } = renderInspector({ freezeAt: 2.5 });
    expect(container.textContent).toContain("Freeze at playhead");
  });

  it("captures freeze at playhead position", async () => {
    const user = userEvent.setup();
    const onUpdateClip = vi.fn();
    // clip.start=2, clip.offset=1, currentTime=4
    // freezeAt = currentTime - clip.start + clip.offset = 4 - 2 + 1 = 3
    const { container } = renderInspector({ freezeAt: 0 }, { onUpdateClip, currentTime: 4 });

    const buttons = container.querySelectorAll("button");
    const captureBtn = Array.from(buttons).find(
      btn => btn.textContent?.includes("Freeze at playhead"),
    );
    expect(captureBtn).toBeTruthy();
    await user.click(captureBtn!);
    expect(onUpdateClip).toHaveBeenCalledWith("clip-1", { freezeAt: 3 });
  });
});
