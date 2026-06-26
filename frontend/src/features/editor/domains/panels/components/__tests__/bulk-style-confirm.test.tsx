/**
 * F-D-04: 字幕の一括スタイル変更 — 確認ダイアログ UI テスト
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-D-04
 * AC: 0_acceptance.md AC-6
 *
 * isCustomized 判定ルール (2_plan.md §1 F-D-04 確定):
 *   SIGNATURE_FIELDS = ["color", "fontSize", "fontFamily", "fontWeight",
 *     "backgroundColor", "backgroundOpacity", "strokes", "dropShadows", "textShadow"]
 *   DEFAULT_PRESETS のいずれとも deep-equal で一致しない → カスタマイズあり
 *
 * 確認ダイアログのトリガー:
 *   - 適用先 clip のうち 1 件でも isCustomized === true → Dialog 表示
 *   - confirm 押下 → onConfirm (handleBulkUpdateClips) 呼ばれる
 *   - cancel 押下 → onConfirm 呼ばれない
 */

import type { TextOverlayStyle } from "../../../../types";
import type { TextPreset } from "../panel-presets";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTextOverlay } from "@/__test-utils__/editor-factories";

// BulkStyleConfirmDialog: inspector-panel.tsx のバルク適用 UI に含まれる想定だが、
// テスタビリティのため独立したコンポーネント (panel-presets.tsx または inspector-panel.tsx から切り出し) を想定
//
// コントラクト:
//   export function BulkStyleConfirmDialog(props: {
//     open: boolean
//     customizedCount: number
//     totalCount: number
//     onConfirm: () => void
//     onCancel: () => void
//   }): JSX.Element
//
// また isCustomized 関数も独立してエクスポートされることを期待:
//   export function isCustomized(overlay: TextOverlayStyle, presets: TextPreset[]): boolean
const { BulkStyleConfirmDialog, isCustomized } = await import("../bulk-style-confirm");

afterEach(() => {
  cleanup();
});

// テスト用プリセット: SIGNATURE_FIELDS に一致する overlay を定義
const TEST_PRESET: TextPreset = {
  id: "test-preset",
  label: "テストプリセット",
  overlay: {
    color: "#ffffff",
    fontSize: 48,
    fontFamily: "Inter, sans-serif",
    fontWeight: "bold",
    backgroundColor: "#000000",
    backgroundOpacity: 0,
    strokes: undefined,
    dropShadows: undefined,
    textShadow: undefined,
  },
};

const PRESETS: TextPreset[] = [TEST_PRESET];

describe("isCustomized", () => {
  it("overlay が TEST_PRESET の SIGNATURE_FIELDS と完全一致 → カスタマイズなし (false)", () => {
    const overlay = makeTextOverlay({
      color: "#ffffff",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
    });
    expect(isCustomized(overlay, PRESETS)).toBe(false);
  });

  it("fontSize が異なる → カスタマイズあり (true)", () => {
    const overlay = makeTextOverlay({
      color: "#ffffff",
      fontSize: 60, // プリセットと異なる
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
    });
    expect(isCustomized(overlay, PRESETS)).toBe(true);
  });

  it("color が異なる → カスタマイズあり (true)", () => {
    const overlay = makeTextOverlay({
      color: "#ff0000", // プリセットと異なる
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      backgroundColor: "#000000",
      backgroundOpacity: 0,
    });
    expect(isCustomized(overlay, PRESETS)).toBe(true);
  });

  it("空のプリセット配列 → 常にカスタマイズあり (true)", () => {
    const overlay = makeTextOverlay();
    expect(isCustomized(overlay, [])).toBe(true);
  });

  it("position / animation の違いはカスタマイズと判定しない (SIGNATURE_FIELDS 対象外)", () => {
    const overlay: TextOverlayStyle = {
      ...makeTextOverlay({
        color: "#ffffff",
        fontSize: 48,
        fontFamily: "Inter, sans-serif",
        fontWeight: "bold",
        backgroundColor: "#000000",
        backgroundOpacity: 0,
      }),
      position: { x: 0, y: 0 }, // 異なる position
      animation: { enter: "slide-up", enterDuration: 1, exit: "fade-out", exitDuration: 1 }, // 異なる animation
    };
    expect(isCustomized(overlay, PRESETS)).toBe(false);
  });
});

describe("BulkStyleConfirmDialog", () => {
  describe("全 clip がプリセット一致 (カスタマイズなし) → ダイアログを出さない場合のテスト", () => {
    it("open=false の時、ダイアログコンテンツが非表示", () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      render(
        <BulkStyleConfirmDialog
          open={false}
          customizedCount={0}
          totalCount={3}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />,
      );
      // ダイアログが表示されていない
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  describe("カスタマイズありのクリップが存在する → ダイアログが表示される", () => {
    it("open=true の時、ダイアログが表示される", () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      render(
        <BulkStyleConfirmDialog
          open={true}
          customizedCount={2}
          totalCount={5}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />,
      );
      // ダイアログが表示される
      expect(screen.getByRole("dialog")).toBeDefined();
    });

    it("件数 (N 件中 M 件がカスタマイズ済み) がダイアログ本文に表示される", () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      render(
        <BulkStyleConfirmDialog
          open={true}
          customizedCount={2}
          totalCount={5}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />,
      );
      // 件数が表示される (2 件中 / 5 件のいずれかの文言)
      const dialogText = screen.getByRole("dialog").textContent ?? "";
      expect(dialogText).toMatch(/2|5/);
    });

    it("confirm ボタンクリック → onConfirm が呼ばれる", async () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      render(
        <BulkStyleConfirmDialog
          open={true}
          customizedCount={1}
          totalCount={3}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />,
      );
      // 確認ボタン (OK / 適用 / 上書き など) をクリック
      const confirmButton = screen.getByRole("button", { name: /OK|適用|上書き|確認/i });
      fireEvent.click(confirmButton);
      await waitFor(() => {
        expect(onConfirm).toHaveBeenCalledOnce();
      });
    });

    it("cancel ボタンクリック → onConfirm が呼ばれない", async () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      render(
        <BulkStyleConfirmDialog
          open={true}
          customizedCount={1}
          totalCount={3}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />,
      );
      // キャンセルボタンをクリック
      const cancelButton = screen.getByRole("button", { name: /キャンセル|Cancel/i });
      fireEvent.click(cancelButton);
      await waitFor(() => {
        expect(onCancel).toHaveBeenCalledOnce();
        expect(onConfirm).not.toHaveBeenCalled();
      });
    });
  });
});
