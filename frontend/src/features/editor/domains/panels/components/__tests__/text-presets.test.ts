/**
 * F-D-03: 字幕スタイルプリセット拡充 (20+ 種)
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-D-03
 * AC: 0_acceptance.md AC-5
 *
 * 配置: domains/panels/components/text-presets.ts (§0-F で domains/text/ 禁止 → panels/components/ に配置)
 */

import { describe, expect, it } from "vitest";
import { DEFAULT_PRESETS } from "../text-presets";

describe("F-D-03: DEFAULT_PRESETS (字幕プリセット拡充)", () => {
  describe("プリセット数の検証", () => {
    it("DEFAULT_PRESETS は 20 種以上存在する", () => {
      expect(DEFAULT_PRESETS.length).toBeGreaterThanOrEqual(20);
    });
  });

  describe("各プリセットの構造検証", () => {
    it("すべてのプリセットが { id, label, overlay } 構造を持つ", () => {
      for (const preset of DEFAULT_PRESETS) {
        expect(typeof preset.id).toBe("string");
        expect(preset.id.length).toBeGreaterThan(0);
        expect(typeof preset.label).toBe("string");
        expect(preset.label.length).toBeGreaterThan(0);
        expect(typeof preset.overlay).toBe("object");
        expect(preset.overlay).not.toBeNull();
      }
    });

    it("すべての id が ASCII / kebab-case 形式 (/^[a-z]+(-[a-z0-9]+)*$/)", () => {
      const kebabCasePattern = /^[a-z]+(-[a-z0-9]+)*$/;
      for (const preset of DEFAULT_PRESETS) {
        expect(preset.id, `id "${preset.id}" が kebab-case でない`).toMatch(kebabCasePattern);
      }
    });
  });

  describe("id のユニーク性", () => {
    it("すべての id がユニーク (重複なし)", () => {
      const ids = DEFAULT_PRESETS.map(p => p.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(ids.length);
    });
  });

  describe("既存 7 プリセットが破壊されていない", () => {
    const EXPECTED_EXISTING_IDS = [
      "title",
      "caption",
      "subtitle",
      "credit",
      "outlined",
      "outlined-shadow",
      "multi-stroke",
    ];

    it.each(EXPECTED_EXISTING_IDS)("既存プリセット '%s' が存在する", (id) => {
      const found = DEFAULT_PRESETS.some(p => p.id === id);
      expect(found, `プリセット "${id}" が見つからない`).toBe(true);
    });
  });
});
