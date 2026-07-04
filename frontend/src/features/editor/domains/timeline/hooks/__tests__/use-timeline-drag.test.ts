// @vitest-environment jsdom
import type * as React from "react";

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { makeClip, makeTrack } from "@/__test-utils__/editor-factories";
import { useTimelineDrag } from "../use-timeline-drag";

function createScrollContainer() {
  const el = document.createElement("div");
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    right: 800,
    bottom: 400,
    width: 800,
    height: 400,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  Object.defineProperty(el, "scrollTop", { value: 0, writable: true });
  return el;
}

function createMockCallbacks() {
  return {
    onClipUpdate: vi.fn(),
    onSelectClips: vi.fn(),
    onSplitClip: vi.fn(),
    onDragStart: vi.fn(),
    onDragEnd: vi.fn(),
    onOverwriteClips: vi.fn(),
    getSnapTime: vi.fn(() => null),
  };
}

function createMouseEvent(overrides: Partial<React.MouseEvent> = {}): React.MouseEvent {
  return {
    clientX: 100,
    clientY: 50,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    button: 0,
    stopPropagation: vi.fn(),
    preventDefault: vi.fn(),
    currentTarget: document.createElement("div"),
    ...overrides,
  } as unknown as React.MouseEvent;
}

function createNativeMouseEvent(overrides: Partial<MouseEvent> = {}): MouseEvent {
  const event = new MouseEvent("mousemove", {
    clientX: 200,
    clientY: 50,
    ...overrides,
  });
  return event;
}

describe("useTimelineDrag", () => {
  it("初期状態: dragState.mode が 'none'、snapIndicator が null", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [],
        tracks: [makeTrack()],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    expect(result.current.dragState.mode).toBe("none");
    expect(result.current.snapIndicator).toBeNull();
  });

  it("handleMouseDownClip - 未選択クリップのクリックで選択される", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 0, duration: 5 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const event = createMouseEvent();

    act(() => {
      result.current.handleMouseDownClip(event, clip, "move");
    });

    expect(callbacks.onSelectClips).toHaveBeenCalledWith(["clip-1"]);
    expect(callbacks.onDragStart).toHaveBeenCalled();
    expect(result.current.dragState.mode).toBe("move");
    expect(result.current.dragState.clipIds).toContain("clip-1");
  });

  it("handleMouseDownClip - Ctrl+クリックで複数選択に追加される", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip1 = makeClip({ id: "clip-1", trackId: "track-1", start: 0, duration: 5 });
    const clip2 = makeClip({ id: "clip-2", trackId: "track-1", start: 6, duration: 3 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip1, clip2],
        tracks: [track],
        selectedClipIds: ["clip-1"],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const event = createMouseEvent({ ctrlKey: true });

    act(() => {
      result.current.handleMouseDownClip(event, clip2, "move");
    });

    expect(callbacks.onSelectClips).toHaveBeenCalledWith(["clip-1", "clip-2"]);
  });

  it("handleMouseDownClip - razor ツールで onSplitClip が呼ばれる", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 2, duration: 5 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "razor",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const currentTarget = document.createElement("div");
    vi.spyOn(currentTarget, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      right: 500,
      bottom: 80,
      width: 500,
      height: 80,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    const event = createMouseEvent({ clientX: 150, currentTarget: currentTarget as EventTarget & Element });

    act(() => {
      result.current.handleMouseDownClip(event, clip, "move");
    });

    expect(callbacks.onSplitClip).toHaveBeenCalledWith("clip-1", expect.any(Number));
    // splitTime = clip.start + clickX / zoomLevel = 2 + 150/100 = 3.5
    expect(callbacks.onSplitClip).toHaveBeenCalledWith("clip-1", 3.5);
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
  });

  it("handleMouseDownClip - ロックされたクリップは無視される", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 0, duration: 5, isLocked: true });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const event = createMouseEvent();

    act(() => {
      result.current.handleMouseDownClip(event, clip, "move");
    });

    expect(callbacks.onSelectClips).not.toHaveBeenCalled();
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
    expect(result.current.dragState.mode).toBe("none");
  });

  it("handleMouseDownClip - ロックされたトラック上のクリップは無視される", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 0, duration: 5 });
    const track = makeTrack({ id: "track-1", isLocked: true });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    act(() => {
      result.current.handleMouseDownClip(createMouseEvent(), clip, "move");
    });

    expect(callbacks.onSelectClips).not.toHaveBeenCalled();
    expect(callbacks.onDragStart).not.toHaveBeenCalled();
    expect(result.current.dragState.mode).toBe("none");
  });

  it("handleDragMove - move モードでクリップが水平移動する", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 2, duration: 5, offset: 0 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    // ドラッグ開始 (startX=100)
    const downEvent = createMouseEvent({ clientX: 100, clientY: 50 });
    act(() => {
      result.current.handleMouseDownClip(downEvent, clip, "move");
    });

    // 右へ 300px 移動 → deltaSeconds = 300/100 = 3s
    const moveEvent = createNativeMouseEvent({ clientX: 400, clientY: 50 });
    act(() => {
      result.current.handleDragMove(moveEvent);
    });

    // start: 2 + 3 = 5
    expect(callbacks.onClipUpdate).toHaveBeenCalledWith(
      "clip-1",
      expect.objectContaining({
        start: 5,
      }),
      { resolveOverlaps: false },
    );
  });

  it("handleDragMove - trim-start モードで開始位置が変わり最小 duration が維持される", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 2, duration: 3, offset: 0 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const downEvent = createMouseEvent({ clientX: 200, clientY: 50 });
    act(() => {
      result.current.handleMouseDownClip(downEvent, clip, "trim-start");
    });

    // 右へ 100px 移動 → deltaSeconds = 1s
    // newStart = 2 + 1 = 3, newDuration = 3 - 1 = 2, newOffset = 0 + 1 = 1
    const moveEvent = createNativeMouseEvent({ clientX: 300, clientY: 50 });
    act(() => {
      result.current.handleDragMove(moveEvent);
    });

    expect(callbacks.onClipUpdate).toHaveBeenCalledWith(
      "clip-1",
      {
        start: 3,
        duration: 2,
        offset: 1,
      },
      { resolveOverlaps: false },
    );
  });

  it("handleDragMove - trim-start モードで最小 duration (0.5s) が強制される", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 2, duration: 1, offset: 0 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const downEvent = createMouseEvent({ clientX: 200, clientY: 50 });
    act(() => {
      result.current.handleMouseDownClip(downEvent, clip, "trim-start");
    });

    // 右へ 500px → deltaSeconds = 5s, 但し maxDelta = duration - 0.5 = 0.5 で制限
    // validDelta = 0.5, newStart = 2.5, newDuration = 0.5, newOffset = 0.5
    const moveEvent = createNativeMouseEvent({ clientX: 700, clientY: 50 });
    act(() => {
      result.current.handleDragMove(moveEvent);
    });

    expect(callbacks.onClipUpdate).toHaveBeenCalledWith(
      "clip-1",
      {
        start: 2.5,
        duration: 0.5,
        offset: 0.5,
      },
      { resolveOverlaps: false },
    );
  });

  it("handleDragMove - trim-end モードで duration が変わり最小 0.5s が維持される", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 2, duration: 3, offset: 0 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const downEvent = createMouseEvent({ clientX: 200, clientY: 50 });
    act(() => {
      result.current.handleMouseDownClip(downEvent, clip, "trim-end");
    });

    // 左へ 500px → deltaSeconds = -5s, newDuration = 3 - 5 = -2 → min 0.5 なのでスキップ
    const moveEvent = createNativeMouseEvent({ clientX: -300, clientY: 50 });
    act(() => {
      result.current.handleDragMove(moveEvent);
    });

    // newDuration = 3 + (-5) = -2 < 0.5 なので onClipUpdate は呼ばれない
    expect(callbacks.onClipUpdate).not.toHaveBeenCalled();
  });

  it("handleDragMove - trim-end モードの更新中はオーバーラップ解消をスキップする", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 2, duration: 3, offset: 0 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const downEvent = createMouseEvent({ clientX: 200, clientY: 50 });
    act(() => {
      result.current.handleMouseDownClip(downEvent, clip, "trim-end");
    });

    const moveEvent = createNativeMouseEvent({ clientX: 300, clientY: 50 });
    act(() => {
      result.current.handleDragMove(moveEvent);
    });

    expect(callbacks.onClipUpdate).toHaveBeenCalledWith(
      "clip-1",
      { duration: 4 },
      { resolveOverlaps: false },
    );
  });

  it("handleDragEnd - ドラッグ状態がリセットされ onDragEnd が呼ばれる", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 0, duration: 5 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    // ドラッグ開始
    const downEvent = createMouseEvent({ clientX: 100, clientY: 50 });
    act(() => {
      result.current.handleMouseDownClip(downEvent, clip, "move");
    });
    expect(result.current.dragState.mode).toBe("move");

    // ドラッグ終了
    act(() => {
      result.current.handleDragEnd();
    });

    expect(result.current.dragState.mode).toBe("none");
    expect(result.current.snapIndicator).toBeNull();
    expect(callbacks.onDragEnd).toHaveBeenCalled();
  });

  it("handleDragEnd - move モードで onOverwriteClips が呼ばれる", () => {
    const scrollContainer = createScrollContainer();
    const callbacks = createMockCallbacks();
    const clip = makeClip({ id: "clip-1", trackId: "track-1", start: 0, duration: 5 });
    const track = makeTrack({ id: "track-1" });

    const { result } = renderHook(() =>
      useTimelineDrag({
        clips: [clip],
        tracks: [track],
        selectedClipIds: [],
        zoomLevel: 100,
        tool: "select",
        snapEnabled: false,
        scrollContainerRef: { current: scrollContainer } as React.RefObject<HTMLDivElement | null>,
        ...callbacks,
      }),
    );

    const downEvent = createMouseEvent({ clientX: 100, clientY: 50 });
    act(() => {
      result.current.handleMouseDownClip(downEvent, clip, "move");
    });

    act(() => {
      result.current.handleDragEnd();
    });

    expect(callbacks.onOverwriteClips).toHaveBeenCalledWith(["clip-1"]);
  });
});
