/** @vitest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorPlayback } from "./use-editor-playback";

describe("useEditorPlayback", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      return window.setTimeout(() => callback(performance.now()), 16) as unknown as number;
    });
    vi.stubGlobal("cancelAnimationFrame", (handle: number) => {
      window.clearTimeout(handle);
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("再生中は currentTime が進む", () => {
    const { result } = renderHook(() => useEditorPlayback(10));

    act(() => {
      result.current.setIsPlaying(true);
    });

    act(() => {
      vi.advanceTimersByTime(100);
    });

    expect(result.current.currentTime).toBeGreaterThan(0);
    expect(result.current.isPlaying).toBe(true);
  });

  it("duration に到達すると停止して clamp される", () => {
    const { result } = renderHook(() => useEditorPlayback(0.05));

    act(() => {
      result.current.setIsPlaying(true);
    });

    act(() => {
      vi.advanceTimersByTime(200);
    });

    expect(result.current.currentTime).toBe(0.05);
    expect(result.current.isPlaying).toBe(false);
  });

  it("seek は duration 範囲に clamp される", () => {
    const { result } = renderHook(() => useEditorPlayback(5));

    act(() => {
      result.current.handleSeek(10);
    });
    expect(result.current.currentTime).toBe(5);

    act(() => {
      result.current.handleSeek(-1);
    });
    expect(result.current.currentTime).toBe(0);
  });
});
