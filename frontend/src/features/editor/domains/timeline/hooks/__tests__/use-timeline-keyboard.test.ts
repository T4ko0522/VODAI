import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeTrack } from "@/__test-utils__/editor-factories";
import { useTimelineKeyboard } from "../use-timeline-keyboard";

function fireKey(key: string, opts: Partial<KeyboardEventInit> = {}) {
  window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...opts }));
}

function makeOptions(overrides: Record<string, unknown> = {}) {
  return {
    clips: [
      makeClip({ id: "c1", trackId: "t1", start: 0, duration: 3 }),
      makeClip({ id: "c2", trackId: "t1", start: 5, duration: 3 }),
    ],
    tracks: [makeTrack({ id: "t1" })],
    selectedClipIds: ["c1"],
    currentTime: 2,
    duration: 30,
    zoomLevel: 100,
    isPlaying: false,
    onSelectClips: vi.fn(),
    onDeleteClip: vi.fn(),
    onDuplicateClip: vi.fn(),
    onClipUpdate: vi.fn(),
    onSeek: vi.fn(),
    onTogglePlayback: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    ...overrides,
  };
}

describe("useTimelineKeyboard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("Space -> onTogglePlayback が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey(" ");

    expect(opts.onTogglePlayback).toHaveBeenCalledOnce();
  });

  it("Delete -> onDeleteClip が selectedClipIds で呼ばれる", () => {
    const opts = makeOptions({ selectedClipIds: ["c1", "c2"] });
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("Delete");

    expect(opts.onDeleteClip).toHaveBeenCalledWith(["c1", "c2"]);
  });

  it("Backspace -> onDeleteClip が selectedClipIds で呼ばれる", () => {
    const opts = makeOptions({ selectedClipIds: ["c1"] });
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("Backspace");

    expect(opts.onDeleteClip).toHaveBeenCalledWith(["c1"]);
  });

  it("Ctrl+Z -> onUndo が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("z", { ctrlKey: true });

    expect(opts.onUndo).toHaveBeenCalledOnce();
    expect(opts.onRedo).not.toHaveBeenCalled();
  });

  it("Ctrl+Shift+Z -> onRedo が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("z", { ctrlKey: true, shiftKey: true });

    expect(opts.onRedo).toHaveBeenCalledOnce();
    expect(opts.onUndo).not.toHaveBeenCalled();
  });

  it("Ctrl+A -> onSelectClips が全クリップIDで呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("a", { ctrlKey: true });

    expect(opts.onSelectClips).toHaveBeenCalledWith(["c1", "c2"]);
  });

  it("Home -> onSeek(0) が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("Home");

    expect(opts.onSeek).toHaveBeenCalledWith(0);
  });

  it("End -> onSeek(duration) が呼ばれる", () => {
    const opts = makeOptions({ duration: 42 });
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("End");

    expect(opts.onSeek).toHaveBeenCalledWith(42);
  });

  it("Escape -> onSelectClips([]) が呼ばれる", () => {
    const opts = makeOptions({ selectedClipIds: ["c1"] });
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("Escape");

    expect(opts.onSelectClips).toHaveBeenCalledWith([]);
  });

  it("input 要素にフォーカス中はキーイベントを無視する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    const input = document.createElement("input");
    document.body.appendChild(input);

    const event = new KeyboardEvent("keydown", {
      key: " ",
      bubbles: true,
    });
    Object.defineProperty(event, "target", { value: input });
    window.dispatchEvent(event);

    expect(opts.onTogglePlayback).not.toHaveBeenCalled();

    document.body.removeChild(input);
  });

  it("選択クリップがない場合は Delete/Backspace で onDeleteClip を呼ばない", () => {
    const opts = makeOptions({ selectedClipIds: [] });
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("Delete");
    fireKey("Backspace");

    expect(opts.onDeleteClip).not.toHaveBeenCalled();
  });
});
