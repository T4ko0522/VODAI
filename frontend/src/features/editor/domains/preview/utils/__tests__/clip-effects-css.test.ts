/**
 * F-C-01: ClipEffects 6 種 CSS filter 描画
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-C-01 §0-B
 * AC: 0_acceptance.md AC-1
 *
 * CSS filter 変換表 (§0-B 確定):
 *   brightness:  -100..100 / default 0 → brightness(${1 + v/100})
 *   contrast:    -100..100 / default 0 → contrast(${1 + v/100})
 *   saturation:  -100..100 / default 0 → saturate(${1 + v/100})
 *   hue:         -180..180 / default 0 → hue-rotate(${v}deg)
 *   blur:         0..20   / default 0 → blur(${Math.max(0,v)}px)
 *   grayscale:    0..100  / default 0 → grayscale(${v/100})
 *
 * フィルタ列の順序: brightness → contrast → saturation → hue → blur → grayscale (型定義順)
 */

import type { ClipEffects } from "../../../../types";
import { describe, expect, it } from "vitest";
import { effectsToFilterString } from "../clip-effects-css";

describe("effectsToFilterString", () => {
  describe("undefined / デフォルト値 → undefined を返す", () => {
    it("undefined 入力 → undefined を返す", () => {
      expect(effectsToFilterString(undefined)).toBeUndefined();
    });

    it("空オブジェクト {} → undefined を返す (全デフォルト扱い)", () => {
      expect(effectsToFilterString({})).toBeUndefined();
    });

    it("全フィールドがデフォルト値 (0) → undefined を返す", () => {
      const allDefault: ClipEffects = {
        brightness: 0,
        contrast: 0,
        saturation: 0,
        hue: 0,
        blur: 0,
        grayscale: 0,
      };
      expect(effectsToFilterString(allDefault)).toBeUndefined();
    });
  });

  describe("brightness の変換", () => {
    it("brightness=50 → 'brightness(1.5)'", () => {
      expect(effectsToFilterString({ brightness: 50 })).toBe("brightness(1.5)");
    });

    it("brightness=-50 → 'brightness(0.5)'", () => {
      expect(effectsToFilterString({ brightness: -50 })).toBe("brightness(0.5)");
    });

    it("brightness=100 → 'brightness(2)'", () => {
      expect(effectsToFilterString({ brightness: 100 })).toBe("brightness(2)");
    });

    it("brightness=-100 → 'brightness(0)'", () => {
      expect(effectsToFilterString({ brightness: -100 })).toBe("brightness(0)");
    });
  });

  describe("contrast の変換", () => {
    it("contrast=50 → 'contrast(1.5)'", () => {
      expect(effectsToFilterString({ contrast: 50 })).toBe("contrast(1.5)");
    });

    it("contrast=-50 → 'contrast(0.5)'", () => {
      expect(effectsToFilterString({ contrast: -50 })).toBe("contrast(0.5)");
    });
  });

  describe("saturation の変換", () => {
    it("saturation=50 → 'saturate(1.5)'", () => {
      expect(effectsToFilterString({ saturation: 50 })).toBe("saturate(1.5)");
    });

    it("saturation=-50 → 'saturate(0.5)'", () => {
      expect(effectsToFilterString({ saturation: -50 })).toBe("saturate(0.5)");
    });
  });

  describe("hue の変換", () => {
    it("hue=90 → 'hue-rotate(90deg)'", () => {
      expect(effectsToFilterString({ hue: 90 })).toBe("hue-rotate(90deg)");
    });

    it("hue=-90 → 'hue-rotate(-90deg)'", () => {
      expect(effectsToFilterString({ hue: -90 })).toBe("hue-rotate(-90deg)");
    });

    it("hue=180 → 'hue-rotate(180deg)'", () => {
      expect(effectsToFilterString({ hue: 180 })).toBe("hue-rotate(180deg)");
    });
  });

  describe("blur の変換 (負値クランプ)", () => {
    it("blur=5 → 'blur(5px)'", () => {
      expect(effectsToFilterString({ blur: 5 })).toBe("blur(5px)");
    });

    it("blur=-3 → 'blur(0px)' (負値クランプ)", () => {
      expect(effectsToFilterString({ blur: -3 })).toBe("blur(0px)");
    });

    it("blur=20 → 'blur(20px)'", () => {
      expect(effectsToFilterString({ blur: 20 })).toBe("blur(20px)");
    });
  });

  describe("grayscale の変換", () => {
    it("grayscale=100 → 'grayscale(1)'", () => {
      expect(effectsToFilterString({ grayscale: 100 })).toBe("grayscale(1)");
    });

    it("grayscale=50 → 'grayscale(0.5)'", () => {
      expect(effectsToFilterString({ grayscale: 50 })).toBe("grayscale(0.5)");
    });
  });

  describe("複数フィールドの組み合わせ (順序固定: brightness → contrast → saturation → hue → blur → grayscale)", () => {
    it("brightness=10, grayscale=50 → 'brightness(1.1) grayscale(0.5)'", () => {
      expect(effectsToFilterString({ brightness: 10, grayscale: 50 })).toBe(
        "brightness(1.1) grayscale(0.5)",
      );
    });

    it("saturation=0, hue=90 → 'hue-rotate(90deg)' (saturation=0 はデフォルト扱い)", () => {
      expect(effectsToFilterString({ saturation: 0, hue: 90 })).toBe("hue-rotate(90deg)");
    });

    it("brightness=10, contrast=20 → 'brightness(1.1) contrast(1.2)' (順序固定)", () => {
      expect(effectsToFilterString({ brightness: 10, contrast: 20 })).toBe(
        "brightness(1.1) contrast(1.2)",
      );
    });

    it("全 6 フィールドに非デフォルト値を指定 → 空白区切りで連結", () => {
      const effects: ClipEffects = {
        brightness: 10,
        contrast: 20,
        saturation: 30,
        hue: 45,
        blur: 2,
        grayscale: 50,
      };
      expect(effectsToFilterString(effects)).toBe(
        "brightness(1.1) contrast(1.2) saturate(1.3) hue-rotate(45deg) blur(2px) grayscale(0.5)",
      );
    });
  });

  describe("Partial<ClipEffects> の部分指定 (欠損キーは無効化値扱い)", () => {
    it("{ brightness: 10 } → 'brightness(1.1)' のみ (他は無視)", () => {
      const partial: Partial<ClipEffects> = { brightness: 10 };
      expect(effectsToFilterString(partial)).toBe("brightness(1.1)");
    });

    it("{ blur: 5, grayscale: 0 } → 'blur(5px)' (grayscale=0 はデフォルト)", () => {
      expect(effectsToFilterString({ blur: 5, grayscale: 0 })).toBe("blur(5px)");
    });
  });
});
