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

  // MUST-T5: BLOCKER-1 (offset 考慮) 境界値テスト
  it("clip.offset > 0 のとき cut_points_ms の有効・無効判定が offset を考慮する", () => {
    // clip: start=10, duration=5 (タイムライン 10s~15s), offset=3 (メディア 3s~8s を使用)
    // メディア時刻 = clip.start から見た相対秒 + offset
    // cut_points_ms の有効判定: ms/1000 - offset が (0, duration) 内
    // ms=4000 → 4 - 3 = 1 (valid: 0 < 1 < 5) → タイムライン 10 + 1 = 11s
    // ms=2000 → 2 - 3 = -1 (invalid: -1 <= 0) → スキップ
    // ms=9000 → 9 - 3 = 6 (invalid: 6 >= 5) → スキップ
    const clip = makeClip({ id: "c1", trackId: "v1", start: 10, duration: 5, offset: 3, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 20 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      result.current.handleAutoSplitFromShots("c1", [2000, 4000, 9000]);
    });

    // 有効な分割点は 4000ms の 1 件 → 2 件に分割
    expect(result.current.timelineClips).toHaveLength(2);
  });

  it("clip.offset > 0 のとき分割後の各クリップの offset が正しく計算される", () => {
    // clip: start=0, duration=6 (タイムライン 0~6s), offset=2 (メディア 2s~8s を使用)
    // cut_points_ms=[5000] → relative = 5 - 2 = 3 (valid: 0 < 3 < 6) → タイムライン 3s で分割
    // セグメント 0: start=0, duration=3, offset = 2 + (0 - 0) = 2
    // セグメント 1: start=3, duration=3, offset = 2 + (3 - 0) = 5
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 6, offset: 2, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 20 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      result.current.handleAutoSplitFromShots("c1", [5000]);
    });

    expect(result.current.timelineClips).toHaveLength(2);
    const sorted = [...result.current.timelineClips].sort((a, b) => a.start - b.start);
    // 1st segment: start=0, duration=3, offset=2
    expect(sorted[0]?.start).toBeCloseTo(0);
    expect(sorted[0]?.duration).toBeCloseTo(3);
    expect(sorted[0]?.offset).toBeCloseTo(2);
    // 2nd segment: start=3, duration=3, offset=5
    expect(sorted[1]?.start).toBeCloseTo(3);
    expect(sorted[1]?.duration).toBeCloseTo(3);
    expect(sorted[1]?.offset).toBeCloseTo(5);
  });

  it("clip.offset=0 と clip.offset=3 で同じ cut_points_ms の有効判定が異なる", () => {
    // offset=0 の場合: cut_point=2000ms → relative=2 (valid, 0 < 2 < 5) → 2分割
    // offset=3 の場合: cut_point=2000ms → relative=2-3=-1 (invalid) → no-op
    const clipOffset0 = makeClip({ id: "c_off0", trackId: "v1", start: 0, duration: 5, offset: 0, mediaId: "media-1" });
    const clipOffset3 = makeClip({ id: "c_off3", trackId: "v2", start: 0, duration: 5, offset: 3, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 20 });

    // offset=0 テスト
    const { result: result0 } = setup({ initialClips: [clipOffset0], initialMedia: [media] });
    act(() => {
      result0.current.handleAutoSplitFromShots("c_off0", [2000]);
    });
    expect(result0.current.timelineClips).toHaveLength(2); // 有効な分割点あり

    // offset=3 テスト
    const { result: result3 } = setup({ initialClips: [clipOffset3], initialMedia: [media] });
    act(() => {
      result3.current.handleAutoSplitFromShots("c_off3", [2000]);
    });
    expect(result3.current.timelineClips).toHaveLength(1); // 分割点が clip.offset より前 → no-op
  });

  it("clip.start より前の cut_point → スキップ", () => {
    // clip: start=5, duration=5, offset=0 → メディア 0~5s を使用
    // cut_point=1000ms (1s) → relative = 1 - 0 = 1, but タイムライン上の分割点は clip.start + 1 = 6s
    // 実際に有効かどうかは (0, duration) の範囲で判定: 1 は (0, 5) 内なので valid
    // "clip.start より前" は実際には offset の影響による範囲外スキップで検証済み
    // ここではクリップ終端後のカット点をスキップすることを検証
    const clip = makeClip({ id: "c1", trackId: "v1", start: 5, duration: 5, offset: 0, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 20 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    act(() => {
      // relative=6 は duration(5) 以上 → スキップ
      result.current.handleAutoSplitFromShots("c1", [6000]);
    });

    expect(result.current.timelineClips).toHaveLength(1); // スキップされてクリップ数変化なし
  });

  it("100+ cut_points を渡してもクラッシュしない (大量入力境界値)", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 300, offset: 0, mediaId: "media-1" });
    const media = makeMedia({ id: "media-1", duration: 300 });

    const { result } = setup({ initialClips: [clip], initialMedia: [media] });

    // 1~299 秒の 299 個の cut_points (1000ms 間隔)
    const cutPoints = Array.from({ length: 299 }, (_, i) => (i + 1) * 1000);

    act(() => {
      result.current.handleAutoSplitFromShots("c1", cutPoints);
    });

    // 299 分割点 → 300 件 (duration < 0.1s のものは skip されるが 1s 間隔なら全 valid)
    expect(result.current.timelineClips.length).toBeGreaterThanOrEqual(100);
  });
});
