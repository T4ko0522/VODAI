/**
 * F-A-02: トラック M/S/L ボタン UI テスト — Timeline コンポーネント DOM 検証
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-A-02
 * AC: 0_acceptance.md AC-4
 *
 * MUST-T2: M/S/L ボタンの aria-label が実際の DOM に出ていること、
 * クリックで onTrackUpdate が正しい引数で呼ばれることを検証。
 *
 * Note: Timeline は ResizeObserver を使う hook に依存するため、
 * jsdom 環境では beforeAll で最小 stub を注入する。
 * isLocked ガードの hook semantic テストは use-timeline-state-track.test.ts でカバー。
 */

import type { Track } from "../../../types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";
import { Timeline } from "../timeline";

// jsdom に ResizeObserver が未定義のため最小 stub を注入
beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(() => {
  cleanup();
});

/**
 * Timeline の最小 props を組み立てるヘルパー。
 */
function renderTimeline(tracks: Track[], onTrackUpdate: ReturnType<typeof vi.fn>) {
  const clip = makeClip({ id: "c1", trackId: tracks[0]?.id ?? "v1" });
  const media = makeMedia();

  return render(
    <Timeline
      tracks={tracks}
      clips={[clip]}
      mediaMap={{ [media.id]: media }}
      currentTime={0}
      duration={10}
      zoomLevel={50}
      selectedClipIds={[]}
      tool="select"
      isPlaying={false}
      isLooping={false}
      onPlayPause={vi.fn()}
      onToggleLoop={vi.fn()}
      onSeek={vi.fn()}
      onSelectClips={vi.fn()}
      onZoomChange={vi.fn()}
      onClipUpdate={vi.fn()}
      onSplitClip={vi.fn()}
      onDeleteClip={vi.fn()}
      onDuplicateClip={vi.fn()}
      onToolChange={vi.fn()}
      onDragStart={vi.fn()}
      onTrackUpdate={onTrackUpdate}
      activeTab="timeline"
      onTabChange={vi.fn()}
      hasErrors={false}
    />,
  );
}

describe("Timeline track header M/S/L ボタン (DOM 検証)", () => {
  it("M ボタンに aria-label が設定されている (${track.name} ミュート切替)", () => {
    const track = makeTrack({ id: "v1", name: "Video 1" });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const muteBtn = screen.getByRole("button", { name: "Video 1 ミュート切替" });
    expect(muteBtn).toBeDefined();
    expect(muteBtn.textContent).toBe("M");
  });

  it("S ボタンに aria-label が設定されている (${track.name} ソロ切替)", () => {
    const track = makeTrack({ id: "v1", name: "Video 1" });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const soloBtn = screen.getByRole("button", { name: "Video 1 ソロ切替" });
    expect(soloBtn).toBeDefined();
    expect(soloBtn.textContent).toBe("S");
  });

  it("L ボタンに aria-label が設定されている (${track.name} ロック切替)", () => {
    const track = makeTrack({ id: "v1", name: "Video 1" });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const lockBtn = screen.getByRole("button", { name: "Video 1 ロック切替" });
    expect(lockBtn).toBeDefined();
    expect(lockBtn.textContent).toBe("L");
  });

  it("M ボタンクリック → onTrackUpdate(trackId, { isMuted: true }) が呼ばれる", () => {
    const track = makeTrack({ id: "v1", name: "Video 1", isMuted: false });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const muteBtn = screen.getByRole("button", { name: "Video 1 ミュート切替" });
    fireEvent.click(muteBtn);

    expect(onTrackUpdate).toHaveBeenCalledWith("v1", { isMuted: true });
  });

  it("M ボタンクリック (isMuted=true → false) → onTrackUpdate(trackId, { isMuted: false }) が呼ばれる", () => {
    const track = makeTrack({ id: "v1", name: "Video 1", isMuted: true });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const muteBtn = screen.getByRole("button", { name: "Video 1 ミュート切替" });
    fireEvent.click(muteBtn);

    expect(onTrackUpdate).toHaveBeenCalledWith("v1", { isMuted: false });
  });

  it("S ボタンクリック → onTrackUpdate(trackId, { isSolo: true }) が呼ばれる", () => {
    const track = makeTrack({ id: "v1", name: "Video 1", isSolo: false });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const soloBtn = screen.getByRole("button", { name: "Video 1 ソロ切替" });
    fireEvent.click(soloBtn);

    expect(onTrackUpdate).toHaveBeenCalledWith("v1", { isSolo: true });
  });

  it("L ボタンクリック → onTrackUpdate(trackId, { isLocked: true }) が呼ばれる", () => {
    const track = makeTrack({ id: "v1", name: "Video 1", isLocked: false });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const lockBtn = screen.getByRole("button", { name: "Video 1 ロック切替" });
    fireEvent.click(lockBtn);

    expect(onTrackUpdate).toHaveBeenCalledWith("v1", { isLocked: true });
  });

  it("track.isMuted=true → M ボタンがアクティブスタイル (bg-yellow-500) を持つ", () => {
    const track = makeTrack({ id: "v1", name: "Video 1", isMuted: true });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const muteBtn = screen.getByRole("button", { name: "Video 1 ミュート切替" });
    expect(muteBtn.className).toContain("bg-yellow-500");
  });

  it("track.isSolo=true → S ボタンがアクティブスタイル (bg-green-500) を持つ", () => {
    const track = makeTrack({ id: "v1", name: "Video 1", isSolo: true });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const soloBtn = screen.getByRole("button", { name: "Video 1 ソロ切替" });
    expect(soloBtn.className).toContain("bg-green-500");
  });

  it("track.isLocked=true → L ボタンがアクティブスタイル (bg-red-500) を持つ", () => {
    const track = makeTrack({ id: "v1", name: "Video 1", isLocked: true });
    const onTrackUpdate = vi.fn();

    renderTimeline([track], onTrackUpdate);

    const lockBtn = screen.getByRole("button", { name: "Video 1 ロック切替" });
    expect(lockBtn.className).toContain("bg-red-500");
  });
});
