/**
 * F-F-04: 自動シーン分割 — handleAutoSplitFromShots hook テスト
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-F-04 §0-D
 * AC: 0_acceptance.md AC-9
 *
 * handleAutoSplitFromShots(clipId, cutPointsMs) の仕様:
 *   - cutPointsMs をクリップ範囲内でフィルタし、昇順ソート
 *   - N 個の分割点 → N+1 件のクリップ
 *   - 1 回の commitTimelineChange (= history が +1 になる)
 *   - cutPointsMs が空配列 → no-op
 *   - クリップ範囲外の cut_point → スキップ
 *   - duration < 0.1s になる分割はスキップ (既存 handleSplitClip 規定踏襲)
 */

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia } from "@/__test-utils__/editor-factories";
import { useTimelineState } from "../use-timeline-state";

vi.mock("../use-blob-url-lifecycle", () => ({
  useBlobUrlLifecycle: vi.fn(),
}));

function setup(opts: Parameters<typeof useTimelineState>[0] = {}) {
  return renderHook(() => useTimelineState(opts));
}

describe("handleAutoSplitFromShots", () => {
  it("handleAutoSplitFromShots が useTimelineState に存在する", () => {
    const { result } = setup();
    expect(typeof result.current.handleAutoSplitFromShots).toBe("function");
  });

  it("cut_points_ms=[2000, 5000, 8000] でクリップが 4 件に分割される", () => {
    // clip: start=0, duration=10s → 0~10s の範囲
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 10, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 10 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      result.current.handleAutoSplitFromShots("c1", [2000, 5000, 8000]);
    });

    // 3 分割点 → 4 件
    expect(result.current.timelineClips).toHaveLength(4);
  });

  it("分割後のクリップの duration が正しい (2s, 3s, 3s, 2s)", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 10, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 10 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      result.current.handleAutoSplitFromShots("c1", [2000, 5000, 8000]);
    });

    const sorted = [...result.current.timelineClips].sort((a, b) => a.start - b.start);
    expect(sorted[0]?.duration).toBeCloseTo(2);
    expect(sorted[1]?.duration).toBeCloseTo(3);
    expect(sorted[2]?.duration).toBeCloseTo(3);
    expect(sorted[3]?.duration).toBeCloseTo(2);
  });

  it("1 回の呼び出しで history が 1 件だけ追加される (single Undo)", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 10, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 10 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });
    const historyBefore = result.current.history.length;

    act(() => {
      result.current.handleAutoSplitFromShots("c1", [2000, 5000, 8000]);
    });

    expect(result.current.history.length).toBe(historyBefore + 1);
  });

  it("undo で元の 1 件に戻る", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 10, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 10 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      result.current.handleAutoSplitFromShots("c1", [2000, 5000, 8000]);
    });

    act(() => {
      result.current.undo();
    });

    expect(result.current.timelineClips).toHaveLength(1);
    expect(result.current.timelineClips[0]?.id).toBe("c1");
  });

  it("cut_points_ms が空配列 → no-op (clips 変化なし、history 変化なし)", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 10, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 10 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });
    const historyBefore = result.current.history.length;

    act(() => {
      result.current.handleAutoSplitFromShots("c1", []);
    });

    expect(result.current.timelineClips).toHaveLength(1);
    expect(result.current.history.length).toBe(historyBefore);
  });

  it("クリップ範囲外の cut_points_ms はスキップされる", () => {
    // clip: start=5, duration=5 (5s~10s の範囲)
    const clip = makeClip({ id: "c1", trackId: "v1", start: 5, duration: 5, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 20 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      // 2000ms (2s) はクリップ範囲 5s~10s の外 → スキップ
      // 12000ms (12s) もクリップ範囲の外 → スキップ
      // 7000ms (7s) のみ有効
      result.current.handleAutoSplitFromShots("c1", [2000, 7000, 12000]);
    });

    // 有効な分割点は 7s の 1 件 → 2 件に分割
    expect(result.current.timelineClips).toHaveLength(2);
  });

  it("分割後のクリップ ID は重複しない", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 10, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 10 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      result.current.handleAutoSplitFromShots("c1", [2000, 4000, 6000, 8000]);
    });

    const ids = result.current.timelineClips.map(c => c.id);
    const uniqueIds = new Set(ids);
    expect(uniqueIds.size).toBe(ids.length);
  });

  it("既存の handleSplitClip が壊れていない (regression)", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 10, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 10 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      result.current.handleSplitClip("c1", 5); // 5s で分割
    });

    expect(result.current.timelineClips).toHaveLength(2);
    const sorted = [...result.current.timelineClips].sort((a, b) => a.start - b.start);
    expect(sorted[0]?.duration).toBeCloseTo(5);
    expect(sorted[1]?.duration).toBeCloseTo(5);
  });
});
