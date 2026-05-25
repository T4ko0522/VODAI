/**
 * F-D-04: 字幕の一括スタイル変更 — handleBulkUpdateClips hook テスト
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-D-04
 * AC: 0_acceptance.md AC-6
 */

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTextOverlay } from "@/__test-utils__/editor-factories";
import { useTimelineState } from "../use-timeline-state";

vi.mock("../use-blob-url-lifecycle", () => ({
  useBlobUrlLifecycle: vi.fn(),
}));

function setup(opts: Parameters<typeof useTimelineState>[0] = {}) {
  return renderHook(() => useTimelineState(opts));
}

describe("handleBulkUpdateClips", () => {
  it("handleBulkUpdateClips が useTimelineState に存在する", () => {
    const { result } = setup();
    expect(typeof result.current.handleBulkUpdateClips).toBe("function");
  });

  it("複数クリップに一括で変更を適用できる", () => {
    const overlay1 = makeTextOverlay({ fontSize: 36 });
    const overlay2 = makeTextOverlay({ fontSize: 48 });
    const clip1 = makeClip({ id: "c1", trackId: "v1", textOverlay: overlay1 });
    const clip2 = makeClip({ id: "c2", trackId: "v1", textOverlay: overlay2 });
    const clip3 = makeClip({ id: "c3", trackId: "v1" });

    const { result } = setup({
      initialClips: [clip1, clip2, clip3],
      initialMedia: [makeMedia()],
    });

    act(() => {
      result.current.handleBulkUpdateClips(["c1", "c2"], {
        textOverlay: makeTextOverlay({ fontSize: 72 }),
      });
    });

    const updated1 = result.current.timelineClips.find(c => c.id === "c1");
    const updated2 = result.current.timelineClips.find(c => c.id === "c2");
    const unchanged3 = result.current.timelineClips.find(c => c.id === "c3");

    expect(updated1?.textOverlay?.fontSize).toBe(72);
    expect(updated2?.textOverlay?.fontSize).toBe(72);
    // c3 は対象外のため変化なし
    expect(unchanged3?.textOverlay).toBeUndefined();
  });

  it("一括更新は履歴を 1 件だけ追加する (single Undo transaction)", () => {
    const clip1 = makeClip({ id: "c1", trackId: "v1", textOverlay: makeTextOverlay() });
    const clip2 = makeClip({ id: "c2", trackId: "v1", textOverlay: makeTextOverlay() });
    const clip3 = makeClip({ id: "c3", trackId: "v1", textOverlay: makeTextOverlay() });

    const { result } = setup({
      initialClips: [clip1, clip2, clip3],
      initialMedia: [makeMedia()],
    });

    const historyBefore = result.current.history.length;

    act(() => {
      result.current.handleBulkUpdateClips(["c1", "c2", "c3"], {
        textOverlay: makeTextOverlay({ fontSize: 60 }),
      });
    });

    expect(result.current.history.length).toBe(historyBefore + 1);
  });

  it("undo で一括変更前の状態に戻る", () => {
    const overlay1 = makeTextOverlay({ fontSize: 36 });
    const overlay2 = makeTextOverlay({ fontSize: 48 });
    const clip1 = makeClip({ id: "c1", trackId: "v1", textOverlay: overlay1 });
    const clip2 = makeClip({ id: "c2", trackId: "v1", textOverlay: overlay2 });

    const { result } = setup({
      initialClips: [clip1, clip2],
      initialMedia: [makeMedia()],
    });

    act(() => {
      result.current.handleBulkUpdateClips(["c1", "c2"], {
        textOverlay: makeTextOverlay({ fontSize: 72 }),
      });
    });

    act(() => {
      result.current.undo();
    });

    const restored1 = result.current.timelineClips.find(c => c.id === "c1");
    const restored2 = result.current.timelineClips.find(c => c.id === "c2");

    expect(restored1?.textOverlay?.fontSize).toBe(36);
    expect(restored2?.textOverlay?.fontSize).toBe(48);
  });

  it("空配列 clipIds → 何もしない (history 変化なし)", () => {
    const clip1 = makeClip({ id: "c1", trackId: "v1" });

    const { result } = setup({
      initialClips: [clip1],
      initialMedia: [makeMedia()],
    });

    const historyBefore = result.current.history.length;

    act(() => {
      result.current.handleBulkUpdateClips([], { textOverlay: makeTextOverlay({ fontSize: 60 }) });
    });

    expect(result.current.history.length).toBe(historyBefore);
  });
});
