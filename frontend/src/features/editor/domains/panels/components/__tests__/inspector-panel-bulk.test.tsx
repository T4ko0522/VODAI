/**
 * F-D-04: 字幕の一括スタイル変更 — InspectorPanel 統合テスト
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-D-04
 * AC: 0_acceptance.md AC-6
 *
 * MUST-T4: ダイアログ開 → confirm OK → onBulkUpdateClips が 1 回だけ呼ばれる
 * 複数選択時の一括適用 UI が表示され、カスタマイズあり → ダイアログ表示 → confirm 後に適用。
 */

import type { TimelineClip } from "../../../../types";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTextOverlay, makeTrack } from "@/__test-utils__/editor-factories";
import { InspectorPanel } from "../inspector-panel";
import { DEFAULT_PRESETS } from "../text-presets";

afterEach(() => {
  cleanup();
});

/**
 * カスタマイズあり (プリセットと一致しない) textOverlay を持つクリップを作成する
 */
function makeCustomizedTextClip(id: string): TimelineClip {
  return makeClip({
    id,
    trackId: "v1",
    textOverlay: makeTextOverlay({
      fontSize: 99, // DEFAULT_PRESETS のいずれとも一致しない値
      color: "#abcdef",
    }),
  });
}

describe("InspectorPanel 一括適用 UI (MUST-T4)", () => {
  const firstPreset = DEFAULT_PRESETS[0];

  it("複数 text clip 選択 → 一括スタイル適用 UI が表示される", () => {
    const clip1 = makeCustomizedTextClip("c1");
    const clip2 = makeCustomizedTextClip("c2");
    const onUpdateClip = vi.fn();
    const onBulkUpdateClips = vi.fn();

    render(
      <InspectorPanel
        selectedClipId="c1"
        selectedClipIds={["c1", "c2"]}
        clips={[clip1, clip2]}
        mediaMap={{ [makeMedia().id]: makeMedia() }}
        tracks={[makeTrack({ id: "v1" })]}
        onUpdateClip={onUpdateClip}
        onBulkUpdateClips={onBulkUpdateClips}
      />,
    );

    // 一括適用 UI のテキストが 1 件以上表示される
    const bulkElements = screen.queryAllByText(/一括スタイル適用/);
    expect(bulkElements.length).toBeGreaterThanOrEqual(1);
    // 2 件選択中の表示
    expect(screen.queryByText(/2.*件選択|件選択中/)).not.toBeNull();
  });

  it("カスタマイズあり clip → 適用ボタンクリック → 確認ダイアログが表示される", async () => {
    const clip1 = makeCustomizedTextClip("c1");
    const clip2 = makeCustomizedTextClip("c2");
    const onUpdateClip = vi.fn();
    const onBulkUpdateClips = vi.fn();

    render(
      <InspectorPanel
        selectedClipId="c1"
        selectedClipIds={["c1", "c2"]}
        clips={[clip1, clip2]}
        mediaMap={{ [makeMedia().id]: makeMedia() }}
        tracks={[makeTrack({ id: "v1" })]}
        onUpdateClip={onUpdateClip}
        onBulkUpdateClips={onBulkUpdateClips}
      />,
    );

    // 適用ボタンをクリック
    const applyButton = screen.getByRole("button", { name: /件にスタイルを適用/ });
    fireEvent.click(applyButton);

    // ダイアログが表示される (カスタマイズあり → ダイアログが開く)
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeNull();
    });
  });

  it("ダイアログで confirm → onBulkUpdateClips が 1 回呼ばれ選択 clip ID が渡される", async () => {
    const clip1 = makeCustomizedTextClip("c1");
    const clip2 = makeCustomizedTextClip("c2");
    const onUpdateClip = vi.fn();
    const onBulkUpdateClips = vi.fn();

    render(
      <InspectorPanel
        selectedClipId="c1"
        selectedClipIds={["c1", "c2"]}
        clips={[clip1, clip2]}
        mediaMap={{ [makeMedia().id]: makeMedia() }}
        tracks={[makeTrack({ id: "v1" })]}
        onUpdateClip={onUpdateClip}
        onBulkUpdateClips={onBulkUpdateClips}
      />,
    );

    // 適用ボタンをクリック
    const applyButton = screen.getByRole("button", { name: /件にスタイルを適用/ });
    fireEvent.click(applyButton);

    // ダイアログが表示されるまで待つ
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeNull();
    });

    // confirm ボタンをクリック
    const confirmButton = screen.getByRole("button", { name: /OK|適用|上書き|確認/i });
    fireEvent.click(confirmButton);

    // onBulkUpdateClips が 1 回呼ばれる
    await waitFor(() => {
      expect(onBulkUpdateClips).toHaveBeenCalledOnce();
    });

    // c1, c2 の両クリップ ID が含まれる
    const callArgs = onBulkUpdateClips.mock.calls[0];
    const clipIds: string[] = callArgs[0];
    expect(clipIds).toContain("c1");
    expect(clipIds).toContain("c2");
  });

  it("ダイアログで cancel → onBulkUpdateClips が呼ばれない", async () => {
    const clip1 = makeCustomizedTextClip("c1");
    const clip2 = makeCustomizedTextClip("c2");
    const onUpdateClip = vi.fn();
    const onBulkUpdateClips = vi.fn();

    render(
      <InspectorPanel
        selectedClipId="c1"
        selectedClipIds={["c1", "c2"]}
        clips={[clip1, clip2]}
        mediaMap={{ [makeMedia().id]: makeMedia() }}
        tracks={[makeTrack({ id: "v1" })]}
        onUpdateClip={onUpdateClip}
        onBulkUpdateClips={onBulkUpdateClips}
      />,
    );

    // 適用ボタンをクリック
    const applyButton = screen.getByRole("button", { name: /件にスタイルを適用/ });
    fireEvent.click(applyButton);

    // ダイアログが表示されるまで待つ
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeNull();
    });

    // cancel ボタンをクリック
    const cancelButton = screen.getByRole("button", { name: /キャンセル|Cancel/i });
    fireEvent.click(cancelButton);

    // onBulkUpdateClips は呼ばれない
    await waitFor(() => {
      expect(onBulkUpdateClips).not.toHaveBeenCalled();
    });
  });

  it("プリセット一致 clip のみ → 適用ボタンクリック → ダイアログなし・即時適用", async () => {
    // SIGNATURE_FIELDS と完全一致する textOverlay を持つクリップを用意する。
    // isCustomized は SIGNATURE_FIELDS = [color, fontSize, fontFamily, fontWeight,
    //   backgroundColor, backgroundOpacity, strokes, dropShadows, textShadow] で判定。
    // DEFAULT_PRESETS の "caption" (id="caption") はこれらの多くを定義しているが、
    // strokes/dropShadows/textShadow は省略 (undefined)。
    // makeTextOverlay のデフォルトも strokes/dropShadows/textShadow は undefined。
    // "caption" プリセットに完全一致するように各フィールドを指定する。
    const captionPreset = DEFAULT_PRESETS.find(p => p.id === "caption");
    if (!captionPreset)
      return;

    const captionOverlay = captionPreset.overlay;
    // SIGNATURE_FIELDS に完全一致するよう textOverlay を構築
    const matchingTextOverlay = makeTextOverlay({
      color: (captionOverlay.color as string) ?? "#ffffff",
      fontSize: (captionOverlay.fontSize as number) ?? 36,
      fontFamily: (captionOverlay.fontFamily as string) ?? "Inter, sans-serif",
      fontWeight: (captionOverlay.fontWeight as string) ?? "normal",
      backgroundColor: (captionOverlay.backgroundColor as string) ?? undefined,
      backgroundOpacity: (captionOverlay.backgroundOpacity as number) ?? 0,
      strokes: undefined,
      dropShadows: undefined,
      textShadow: undefined,
    });

    const clip1 = makeClip({ id: "c1", trackId: "v1", textOverlay: matchingTextOverlay });
    const clip2 = makeClip({ id: "c2", trackId: "v1", textOverlay: matchingTextOverlay });
    const onUpdateClip = vi.fn();
    const onBulkUpdateClips = vi.fn();

    render(
      <InspectorPanel
        selectedClipId="c1"
        selectedClipIds={["c1", "c2"]}
        clips={[clip1, clip2]}
        mediaMap={{ [makeMedia().id]: makeMedia() }}
        tracks={[makeTrack({ id: "v1" })]}
        onUpdateClip={onUpdateClip}
        onBulkUpdateClips={onBulkUpdateClips}
      />,
    );

    // 適用対象のプリセットを "caption" に切り替える
    const select = screen.getByRole("combobox", { name: /プリセットを選択/ });
    fireEvent.change(select, { target: { value: "caption" } });

    // 適用ボタンをクリック
    const applyButton = screen.getByRole("button", { name: /件にスタイルを適用/ });
    fireEvent.click(applyButton);

    // カスタマイズなし → ダイアログなし → onBulkUpdateClips が即時呼ばれる
    await waitFor(() => {
      expect(onBulkUpdateClips).toHaveBeenCalledOnce();
    });
  });
});
