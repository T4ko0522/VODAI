import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeTrack } from "@/__test-utils__/editor-factories";
import { useTimelineKeyboard } from "../use-timeline-keyboard";

function fireKey(key: string, opts: Partial<KeyboardEventInit> = {}, target?: EventTarget) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts });
  if (opts.isComposing !== undefined) {
    Object.defineProperty(event, "isComposing", { value: opts.isComposing });
  }
  if (target) {
    Object.defineProperty(event, "target", { value: target });
  }
  window.dispatchEvent(event);
  return event;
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
    onSelectClips: vi.fn(),
    onDeleteClip: vi.fn(),
    onDuplicateClip: vi.fn(),
    onClipUpdate: vi.fn(),
    onSeek: vi.fn(),
    onTogglePlayback: vi.fn(),
    onStop: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onCopy: vi.fn(),
    onCut: vi.fn(),
    onPaste: vi.fn(),
    onSplitAtPlayhead: vi.fn(),
    onToggleRazorTool: vi.fn(),
    onShowShortcuts: vi.fn(),
    ...overrides,
  };
}

describe("useTimelineKeyboard", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("Space -> onTogglePlayback が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey(" ");

    expect(opts.onTogglePlayback).toHaveBeenCalledOnce();
  });

  it("Enter -> onTogglePlayback が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    const event = fireKey("Enter");

    expect(event.defaultPrevented).toBe(true);
    expect(opts.onTogglePlayback).toHaveBeenCalledOnce();
  });

  it("button 要素にフォーカス中は Space を無視する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    const button = document.createElement("button");
    document.body.appendChild(button);

    const event = fireKey(" ", {}, button);

    expect(event.defaultPrevented).toBe(false);
    expect(opts.onTogglePlayback).not.toHaveBeenCalled();

    document.body.removeChild(button);
  });

  it("button 要素にフォーカス中でも Ctrl+Z は処理する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    const button = document.createElement("button");
    document.body.appendChild(button);

    const event = fireKey("z", { ctrlKey: true }, button);

    expect(event.defaultPrevented).toBe(true);
    expect(opts.onUndo).toHaveBeenCalledOnce();
  });

  it("data-timeline-clip 上では role=button でも Space と Delete を処理する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    const clip = document.createElement("div");
    clip.setAttribute("role", "button");
    clip.dataset.timelineClip = "true";
    document.body.appendChild(clip);

    fireKey(" ", {}, clip);
    fireKey("Delete", {}, clip);

    expect(opts.onTogglePlayback).toHaveBeenCalledOnce();
    expect(opts.onDeleteClip).toHaveBeenCalledWith(["c1"]);
  });

  it("dialog 表示中は Ctrl+S 以外のグローバルショートカットを無視する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);

    const event = fireKey(" ", {});

    expect(event.defaultPrevented).toBe(false);
    expect(opts.onTogglePlayback).not.toHaveBeenCalled();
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

  it("Ctrl+Y -> onRedo が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("y", { ctrlKey: true });

    expect(opts.onRedo).toHaveBeenCalledOnce();
    expect(opts.onUndo).not.toHaveBeenCalled();
  });

  it("Ctrl+S は input フォーカス中でも preventDefault する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    const input = document.createElement("input");
    document.body.appendChild(input);

    const event = fireKey("s", { ctrlKey: true }, input);

    expect(event.defaultPrevented).toBe(true);
    expect(opts.onTogglePlayback).not.toHaveBeenCalled();

    document.body.removeChild(input);
  });

  it("? -> onShowShortcuts が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("?");

    expect(opts.onShowShortcuts).toHaveBeenCalledOnce();
  });

  it("? は repeat と修飾キー併用では無視する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("?", { repeat: true });
    fireKey("?", { ctrlKey: true });
    fireKey("?", { metaKey: true });
    fireKey("?", { altKey: true });

    expect(opts.onShowShortcuts).not.toHaveBeenCalled();
  });

  it("Space / Enter は repeat なら無視する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey(" ", { repeat: true });
    fireKey("Enter", { repeat: true });

    expect(opts.onTogglePlayback).not.toHaveBeenCalled();
  });

  it("Ctrl+C / Ctrl+X / Ctrl+V はクリップボード操作を委譲する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("c", { ctrlKey: true });
    fireKey("x", { ctrlKey: true });
    fireKey("v", { ctrlKey: true });

    expect(opts.onCopy).toHaveBeenCalledOnce();
    expect(opts.onCut).toHaveBeenCalledOnce();
    expect(opts.onPaste).toHaveBeenCalledWith(2);
    expect(opts.onDeleteClip).not.toHaveBeenCalled();
  });

  it("K -> onStop が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("k");

    expect(opts.onStop).toHaveBeenCalledOnce();
  });

  it("S -> onSplitAtPlayhead が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("s");

    expect(opts.onSplitAtPlayhead).toHaveBeenCalledOnce();
  });

  it("C -> onToggleRazorTool が呼ばれる", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("c");

    expect(opts.onToggleRazorTool).toHaveBeenCalledOnce();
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

    fireKey(" ", {}, input);

    expect(opts.onTogglePlayback).not.toHaveBeenCalled();

    document.body.removeChild(input);
  });

  it("IME 変換中は Ctrl+S も含めて無視する", () => {
    const opts = makeOptions();
    renderHook(() => useTimelineKeyboard(opts));

    const event = fireKey("s", { ctrlKey: true, isComposing: true });

    expect(event.defaultPrevented).toBe(false);
  });

  it("選択クリップがない場合は Delete/Backspace で onDeleteClip を呼ばない", () => {
    const opts = makeOptions({ selectedClipIds: [] });
    renderHook(() => useTimelineKeyboard(opts));

    fireKey("Delete");
    fireKey("Backspace");

    expect(opts.onDeleteClip).not.toHaveBeenCalled();
  });
});
