/**
 * F-B-05: 映像フェードイン / フェードアウト描画
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-B-05
 * AC: 0_acceptance.md AC-2
 *
 * 注: §0-G より fadeIn / fadeOut は秒単位 (AC-2 のミリ秒表記は誤り)
 * 本テストで扱う frame / durationFrames は Remotion フレーム単位 (fps=30 を仮定)
 */

import { describe, expect, it } from "vitest";
import { clampFadeFrames, computeFadeOpacity } from "../clip-fade";

describe("clampFadeFrames", () => {
  describe("合計がクリップ長以内の場合はそのまま返す", () => {
    it("fadeIn=30, fadeOut=30, duration=100 → { fadeIn: 30, fadeOut: 30 }", () => {
      expect(clampFadeFrames(30, 30, 100)).toEqual({ fadeIn: 30, fadeOut: 30 });
    });

    it("fadeIn=0, fadeOut=0 → { fadeIn: 0, fadeOut: 0 }", () => {
      expect(clampFadeFrames(0, 0, 100)).toEqual({ fadeIn: 0, fadeOut: 0 });
    });

    it("fadeIn=50, fadeOut=50, duration=100 → 合計ちょうど → { fadeIn: 50, fadeOut: 50 }", () => {
      expect(clampFadeFrames(50, 50, 100)).toEqual({ fadeIn: 50, fadeOut: 50 });
    });
  });

  describe("合計がクリップ長を超える場合は比率縮小", () => {
    it("fadeIn=60, fadeOut=60, duration=100 → { fadeIn: 50, fadeOut: 50 }", () => {
      expect(clampFadeFrames(60, 60, 100)).toEqual({ fadeIn: 50, fadeOut: 50 });
    });

    it("fadeIn=150, fadeOut=0, duration=100 → { fadeIn: 100, fadeOut: 0 } (片側超過)", () => {
      expect(clampFadeFrames(150, 0, 100)).toEqual({ fadeIn: 100, fadeOut: 0 });
    });

    it("fadeIn=0, fadeOut=150, duration=100 → { fadeIn: 0, fadeOut: 100 }", () => {
      expect(clampFadeFrames(0, 150, 100)).toEqual({ fadeIn: 0, fadeOut: 100 });
    });
  });

  describe("durationFrames=0 のエッジケース", () => {
    it("duration=0 → { fadeIn: 0, fadeOut: 0 }", () => {
      expect(clampFadeFrames(10, 10, 0)).toEqual({ fadeIn: 0, fadeOut: 0 });
    });
  });
});

describe("computeFadeOpacity", () => {
  describe("フェードイン中 (frame < fadeInFrames)", () => {
    it("frame=0 → opacity=0 (フェードイン開始)", () => {
      expect(computeFadeOpacity(0, 100, 30, 30)).toBe(0);
    });

    it("frame=15 → opacity=0.5 (フェードイン中間)", () => {
      expect(computeFadeOpacity(15, 100, 30, 30)).toBeCloseTo(0.5);
    });

    it("frame=30 → opacity=1 (フェードイン完了)", () => {
      expect(computeFadeOpacity(30, 100, 30, 30)).toBe(1);
    });
  });

  describe("中盤定常 (fadeInFrames <= frame <= durationFrames - fadeOutFrames)", () => {
    it("frame=50 (中盤) → opacity=1", () => {
      expect(computeFadeOpacity(50, 100, 30, 30)).toBe(1);
    });

    it("frame=70 (フェードアウト開始直前) → opacity=1", () => {
      expect(computeFadeOpacity(70, 100, 30, 30)).toBe(1);
    });
  });

  describe("フェードアウト中 (frame > durationFrames - fadeOutFrames)", () => {
    it("frame=85 → opacity=0.5 (フェードアウト中間)", () => {
      expect(computeFadeOpacity(85, 100, 30, 30)).toBeCloseTo(0.5);
    });

    it("frame=100 → opacity=0 (フェードアウト完了)", () => {
      expect(computeFadeOpacity(100, 100, 30, 30)).toBe(0);
    });
  });

  describe("fadeIn=0 / fadeOut=0 (フェードなし)", () => {
    it("fadeIn=0, fadeOut=0 → 常に opacity=1 (frame=0)", () => {
      expect(computeFadeOpacity(0, 100, 0, 0)).toBe(1);
    });

    it("fadeIn=0, fadeOut=0 → 常に opacity=1 (frame=100)", () => {
      expect(computeFadeOpacity(100, 100, 0, 0)).toBe(1);
    });
  });

  describe("片側のみフェード", () => {
    it("fadeIn=30 のみ: frame=0 → opacity=0", () => {
      expect(computeFadeOpacity(0, 100, 30, 0)).toBe(0);
    });

    it("fadeIn=30 のみ: frame=100 → opacity=1 (フェードアウトなし)", () => {
      expect(computeFadeOpacity(100, 100, 30, 0)).toBe(1);
    });

    it("fadeOut=30 のみ: frame=0 → opacity=1", () => {
      expect(computeFadeOpacity(0, 100, 0, 30)).toBe(1);
    });

    it("fadeOut=30 のみ: frame=100 → opacity=0", () => {
      expect(computeFadeOpacity(100, 100, 0, 30)).toBe(0);
    });
  });

  describe("境界値テスト", () => {
    it("durationFrames=1, fadeIn=0, fadeOut=0 → frame=0 → opacity=1", () => {
      expect(computeFadeOpacity(0, 1, 0, 0)).toBe(1);
    });

    it("clamp: frame が範囲外でも 0..1 に収まる (frame < 0 は想定外だが保険)", () => {
      const opacity = computeFadeOpacity(-1, 100, 30, 30);
      expect(opacity).toBeGreaterThanOrEqual(0);
      expect(opacity).toBeLessThanOrEqual(1);
    });
  });
});
