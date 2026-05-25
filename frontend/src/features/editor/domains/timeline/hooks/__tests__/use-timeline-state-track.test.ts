/**
 * F-A-02: トラック M/S/L 操作 — handleTrackUpdate / isLocked ガード
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-A-02
 * AC: 0_acceptance.md AC-4
 *
 * MUST-T2: M/S/L ボタンクリック → handleTrackUpdate の配線、および
 * track.isLocked=true のとき handleClipUpdate / handleDeleteClip が no-op になることを検証。
 *
 * Note: timeline.tsx の aria-label ("${track.name} ミュート切替" 等) はソースで確認済み。
 * jsdom 環境での ResizeObserver 未定義により Timeline フルレンダーは不可のため、
 * hook レベルでトラック操作のセマンティクスをテストする。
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

describe("handleTrackUpdate", () => {
  it("handleTrackUpdate が useTimelineState に存在する", () => {
    const { result } = setup();
    expect(typeof result.current.handleTrackUpdate).toBe("function");
  });

  it("isMuted=false → handleTrackUpdate({ isMuted: true }) → track.isMuted が true になる", () => {
    // INITIAL_TRACKS の v1 (isMuted: undefined = falsy) を使う
    const { result } = setup();

    act(() => {
      result.current.handleTrackUpdate("v1", { isMuted: true });
    });

    const updated = result.current.tracks.find(t => t.id === "v1");
    expect(updated?.isMuted).toBe(true);
  });

  it("isMuted=true → handleTrackUpdate({ isMuted: false }) → track.isMuted が false になる", () => {
    const { result } = setup();

    // 先に muted にする
    act(() => {
      result.current.handleTrackUpdate("v1", { isMuted: true });
    });

    act(() => {
      result.current.handleTrackUpdate("v1", { isMuted: false });
    });

    const updated = result.current.tracks.find(t => t.id === "v1");
    expect(updated?.isMuted).toBe(false);
  });

  it("isSolo=false → handleTrackUpdate({ isSolo: true }) → track.isSolo が true になる", () => {
    const { result } = setup();

    act(() => {
      result.current.handleTrackUpdate("v1", { isSolo: true });
    });

    const updated = result.current.tracks.find(t => t.id === "v1");
    expect(updated?.isSolo).toBe(true);
  });

  it("isLocked=false → handleTrackUpdate({ isLocked: true }) → track.isLocked が true になる", () => {
    const { result } = setup();

    act(() => {
      result.current.handleTrackUpdate("v1", { isLocked: true });
    });

    const updated = result.current.tracks.find(t => t.id === "v1");
    expect(updated?.isLocked).toBe(true);
  });

  it("handleTrackUpdate 後に track の値が実際に更新されている (state 更新の確認)", () => {
    // trackUpdate のイミュータブル状態更新を検証する (history は公開 API で確認不可)
    const { result } = setup();

    // v1 は INITIAL_TRACKS に存在する (isLocked: undefined)
    const before = result.current.tracks.find(t => t.id === "v1");
    expect(before?.isMuted).toBeFalsy();

    act(() => {
      result.current.handleTrackUpdate("v1", { isMuted: true });
    });

    const after = result.current.tracks.find(t => t.id === "v1");
    expect(after?.isMuted).toBe(true);
  });
});

describe("track.isLocked=true のクリップ操作ガード", () => {
  // Note: useTimelineState の initialTracks オプションは存在しない。
  // INITIAL_TRACKS (v1~v50) がデフォルト。track.isLocked をセットするには
  // handleTrackUpdate を先に呼ぶ必要がある。
  // trackId "v1" は INITIAL_TRACKS に存在する。

  it("track.isLocked=true のとき handleClipUpdate が変更を適用しない", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 5 });
    const media = makeMedia({ id: "media-1" });

    const { result } = setup({
      initialClips: [clip],
      initialMedia: [media],
    });

    // 先に track を lock
    act(() => {
      result.current.handleTrackUpdate("v1", { isLocked: true });
    });

    act(() => {
      result.current.handleClipUpdate("c1", { start: 10 });
    });

    // isLocked=true → 変更は適用されない
    const updatedClip = result.current.timelineClips.find(c => c.id === "c1");
    expect(updatedClip?.start).toBe(0);
  });

  it("track.isLocked=true のとき handleDeleteClip がクリップを削除しない", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 5 });
    const media = makeMedia({ id: "media-1" });

    const { result } = setup({
      initialClips: [clip],
      initialMedia: [media],
    });

    // 先に track を lock
    act(() => {
      result.current.handleTrackUpdate("v1", { isLocked: true });
    });

    act(() => {
      result.current.handleDeleteClip(["c1"]);
    });

    // isLocked=true → クリップは削除されない
    expect(result.current.timelineClips).toHaveLength(1);
  });

  it("track.isLocked=false のとき handleClipUpdate が変更を適用する", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 5 });
    const media = makeMedia({ id: "media-1" });

    const { result } = setup({
      initialClips: [clip],
      initialMedia: [media],
    });

    // track は default で isLocked=undefined (falsy) なので直接変更を試みる
    act(() => {
      result.current.handleClipUpdate("c1", { start: 3 });
    });

    const updatedClip = result.current.timelineClips.find(c => c.id === "c1");
    expect(updatedClip?.start).toBe(3);
  });

  it("track.isLocked=false のとき handleDeleteClip がクリップを削除する", () => {
    const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 5 });
    const media = makeMedia({ id: "media-1" });

    const { result } = setup({
      initialClips: [clip],
      initialMedia: [media],
    });

    // track は default で isLocked=undefined (falsy)
    act(() => {
      result.current.handleDeleteClip(["c1"]);
    });

    expect(result.current.timelineClips).toHaveLength(0);
  });
});
