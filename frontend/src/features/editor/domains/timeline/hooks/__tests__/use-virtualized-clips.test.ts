import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { makeClip } from "@/__test-utils__/editor-factories";
import { useVirtualizedClips } from "../use-virtualized-clips";

describe("useVirtualizedClips", () => {
  it("空のクリップ配列で空の結果を返す", () => {
    const { result } = renderHook(() =>
      useVirtualizedClips({ clips: [], zoomLevel: 40, scrollLeft: 0, viewportWidth: 800 }),
    );
    expect(result.current.visibleClips).toEqual([]);
    expect(result.current.totalWidth).toBe(2000);
  });

  it("ビューポート内のクリップのみ返す", () => {
    const clips = [
      makeClip({ id: "c1", start: 0, duration: 5 }),
      makeClip({ id: "c2", start: 10, duration: 5 }),
      makeClip({ id: "c3", start: 100, duration: 5 }),
    ];
    // zoomLevel=40, viewportWidth=800 → visible range is about 0s to (800+200)/40 = 25s
    const { result } = renderHook(() =>
      useVirtualizedClips({ clips, zoomLevel: 40, scrollLeft: 0, viewportWidth: 800 }),
    );
    expect(result.current.visibleClips).toHaveLength(2); // c1 and c2
    expect(result.current.visibleClips.map(c => c.id)).toEqual(["c1", "c2"]);
  });

  it("スクロール位置に応じてクリップをフィルタする", () => {
    const clips = [
      makeClip({ id: "c1", start: 0, duration: 5 }),
      makeClip({ id: "c2", start: 50, duration: 5 }),
    ];
    // scrollLeft=1800, zoomLevel=40 → visible start = (1800-200)/40 = 40s, end = (1800+800+200)/40 = 70s
    const { result } = renderHook(() =>
      useVirtualizedClips({ clips, zoomLevel: 40, scrollLeft: 1800, viewportWidth: 800 }),
    );
    expect(result.current.visibleClips).toHaveLength(1);
    expect(result.current.visibleClips[0]!.id).toBe("c2");
  });

  it("totalWidth はクリップ範囲に基づいて計算される", () => {
    const clips = [
      makeClip({ id: "c1", start: 0, duration: 100 }),
    ];
    const { result } = renderHook(() =>
      useVirtualizedClips({ clips, zoomLevel: 40, scrollLeft: 0, viewportWidth: 800 }),
    );
    // maxEnd = 100, totalWidth = max(100*40+500, 2000) = 4500
    expect(result.current.totalWidth).toBe(4500);
  });

  it("最小 totalWidth は 2000", () => {
    const clips = [
      makeClip({ id: "c1", start: 0, duration: 1 }),
    ];
    const { result } = renderHook(() =>
      useVirtualizedClips({ clips, zoomLevel: 10, scrollLeft: 0, viewportWidth: 800 }),
    );
    // maxEnd = 1, totalWidth = max(1*10+500, 2000) = 2000
    expect(result.current.totalWidth).toBe(2000);
  });

  it("バッファ外のクリップは除外される", () => {
    const clips = [
      makeClip({ id: "c1", start: 30, duration: 5 }),
    ];
    // scrollLeft=0, viewportWidth=800, zoomLevel=40, buffer=200
    // visible end = (0+800+200)/40 = 25s
    // clip starts at 30s → outside range
    const { result } = renderHook(() =>
      useVirtualizedClips({ clips, zoomLevel: 40, scrollLeft: 0, viewportWidth: 800 }),
    );
    expect(result.current.visibleClips).toHaveLength(0);
  });
});
