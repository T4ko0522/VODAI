import type { TimelineClip } from "../../../../types";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTimelineSnap } from "../use-timeline-snap";

function makeClip(overrides: Partial<TimelineClip> = {}): TimelineClip {
  return {
    id: "clip-1",
    mediaId: "media-1",
    trackId: "track-1",
    start: 2,
    duration: 3,
    offset: 0,
    speed: 1,
    ...overrides,
  };
}

describe("useTimelineSnap", () => {
  describe("getSnapTime", () => {
    it("グリッドにスナップする（gridInterval=0.5）", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 0, zoomLevel: 100 }),
      );
      // 0.4 → nearest grid = 0.5（gridInterval=0.5, threshold=15/100=0.15）
      expect(result.current.getSnapTime(0.4)).toBe(0.5);
    });

    it("閾値外のときは null を返す", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 10, zoomLevel: 100 }),
      );
      // threshold = 15/100 = 0.15s, 0.3は最寄りgrid 0.5から0.2離れている → null
      expect(result.current.getSnapTime(0.3)).toBeNull();
    });

    it("再生ヘッドにスナップする", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 5.0, zoomLevel: 100 }),
      );
      // 4.95 → playhead 5.0 (距離 0.05 < 閾値 0.15)
      expect(result.current.getSnapTime(4.95)).toBe(5.0);
    });

    it("クリップの開始/終了点にスナップする", () => {
      const clip = makeClip({ start: 3, duration: 2 }); // end = 5
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [clip], currentTime: 0, zoomLevel: 100 }),
      );
      // 2.95 → clip.start 3.0 (距離 0.05 < 閾値 0.15)
      expect(result.current.getSnapTime(2.95)).toBe(3.0);
      // 5.1 → clip end 5.0 (距離 0.1 < 閾値 0.15)
      expect(result.current.getSnapTime(5.1)).toBe(5.0);
    });

    it("ignoreClipIds で指定されたクリップを無視する", () => {
      const clip = makeClip({ id: "c1", start: 3, duration: 2 });
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [clip], currentTime: 10, zoomLevel: 100 }),
      );
      // clip を無視 → grid 3.0 にはスナップする（grid は無視されない）
      expect(result.current.getSnapTime(2.95, ["c1"])).toBe(3.0);
    });

    it("0 にスナップする（常に 0 はスナップポイント）", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 10, zoomLevel: 100 }),
      );
      // 0.05 → 0 (距離 0.05 < 閾値 0.15)
      expect(result.current.getSnapTime(0.05)).toBe(0);
    });

    it("enabled=false のときは常に null を返す", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 0, zoomLevel: 100 }),
      );
      act(() => {
        result.current.toggleSnapEnabled();
      });
      expect(result.current.getSnapTime(0.4)).toBeNull();
    });

    it("zoomLevel が大きいほど閾値が小さくなる", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 0, zoomLevel: 1000 }),
      );
      // threshold = 15/1000 = 0.015s
      // 0.48 → nearest grid 0.5 (距離 0.02 > 閾値 0.015) → null
      expect(result.current.getSnapTime(0.48)).toBeNull();
      // 0.49 → nearest grid 0.5 (距離 0.01 < 閾値 0.015) → 0.5
      expect(result.current.getSnapTime(0.49)).toBe(0.5);
    });
  });

  describe("toggleSnapEnabled / toggleSnapOption", () => {
    it("toggleSnapEnabled でスナップのON/OFFを切り替えられる", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 0, zoomLevel: 100 }),
      );
      expect(result.current.snapConfig.enabled).toBe(true);
      act(() => {
        result.current.toggleSnapEnabled();
      });
      expect(result.current.snapConfig.enabled).toBe(false);
      act(() => {
        result.current.toggleSnapEnabled();
      });
      expect(result.current.snapConfig.enabled).toBe(true);
    });

    it("toggleSnapOption で個別オプションを切り替えられる", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 0, zoomLevel: 100 }),
      );
      expect(result.current.snapConfig.toGrid).toBe(true);
      act(() => {
        result.current.toggleSnapOption("toGrid");
      });
      expect(result.current.snapConfig.toGrid).toBe(false);
    });

    it("setGridInterval でグリッド間隔を変更できる", () => {
      const { result } = renderHook(() =>
        useTimelineSnap({ clips: [], currentTime: 0, zoomLevel: 100 }),
      );
      expect(result.current.snapConfig.gridInterval).toBe(0.5);
      act(() => {
        result.current.setGridInterval(1.0);
      });
      expect(result.current.snapConfig.gridInterval).toBe(1.0);
    });
  });
});
