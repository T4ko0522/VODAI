/** @vitest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useEditorPlayback } from "./use-editor-playback";

describe("useEditorPlayback", () => {
  it("setCurrentTime で外部（Player frameupdate）から時刻を更新できる", () => {
    const { result } = renderHook(() => useEditorPlayback(10));

    act(() => {
      result.current.setCurrentTime(3.5);
    });

    expect(result.current.currentTime).toBe(3.5);
  });

  it("setIsPlaying で再生状態を切り替えられる", () => {
    const { result } = renderHook(() => useEditorPlayback(10));

    expect(result.current.isPlaying).toBe(false);

    act(() => {
      result.current.setIsPlaying(true);
    });
    expect(result.current.isPlaying).toBe(true);

    act(() => {
      result.current.setIsPlaying(false);
    });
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
