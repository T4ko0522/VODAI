// features/preferences/types.ts ユニットテスト (2_plan.md §3: T-01〜T-06)
import { describe, expect, it } from "vitest";
import { getCategoryFromKey, getWeightTier } from "../types";

describe("getCategoryFromKey", () => {
  // T-01: subtitle.font_family → "subtitle"
  it("T-01: 'subtitle.font_family' → 'subtitle'", () => {
    expect(getCategoryFromKey("subtitle.font_family")).toBe("subtitle");
  });

  // T-02: 未知キーは "general"
  it("T-02: 'unknown.foo' → 'general' (未知カテゴリはfallback)", () => {
    expect(getCategoryFromKey("unknown.foo")).toBe("general");
  });

  // T-03: 全カテゴリの確認
  it("T-03: 'color.background' → 'color'", () => {
    expect(getCategoryFromKey("color.background")).toBe("color");
  });

  it("T-03: 'tempo.pacing' → 'tempo'", () => {
    expect(getCategoryFromKey("tempo.pacing")).toBe("tempo");
  });

  it("T-03: 'audio.volume' → 'audio'", () => {
    expect(getCategoryFromKey("audio.volume")).toBe("audio");
  });

  it("T-03: 'layout.margin' → 'layout'", () => {
    expect(getCategoryFromKey("layout.margin")).toBe("layout");
  });

  it("T-03: 'general.style' → 'general'", () => {
    expect(getCategoryFromKey("general.style")).toBe("general");
  });

  // セパレータなしキー → "general"
  it("ドットなしキーは 'general' にフォールバックする", () => {
    expect(getCategoryFromKey("unknownkey")).toBe("general");
  });

  // 空文字 → "general"
  it("空文字列は 'general' にフォールバックする", () => {
    expect(getCategoryFromKey("")).toBe("general");
  });
});

describe("getWeightTier", () => {
  // T-04: effectiveWeight >= 3.0 → "high"
  it("T-04: effectiveWeight=3.5 → 'high' (3.0 以上)", () => {
    expect(getWeightTier(3.5)).toBe("high");
  });

  it("T-04: effectiveWeight=3.0 (境界値) → 'high'", () => {
    expect(getWeightTier(3.0)).toBe("high");
  });

  // T-05: 1.5 <= effectiveWeight < 3.0 → "medium"
  it("T-05: effectiveWeight=2.0 → 'medium' (1.5〜3.0)", () => {
    expect(getWeightTier(2.0)).toBe("medium");
  });

  it("T-05: effectiveWeight=1.5 (境界値) → 'medium'", () => {
    expect(getWeightTier(1.5)).toBe("medium");
  });

  it("T-05: effectiveWeight=2.9 → 'medium'", () => {
    expect(getWeightTier(2.9)).toBe("medium");
  });

  // T-06: effectiveWeight < 1.5 → "low"
  it("T-06: effectiveWeight=1.0 → 'low' (1.5 未満)", () => {
    expect(getWeightTier(1.0)).toBe("low");
  });

  it("T-06: effectiveWeight=0.1 (最小値) → 'low'", () => {
    expect(getWeightTier(0.1)).toBe("low");
  });

  it("T-06: effectiveWeight=1.4 (境界値前後) → 'low'", () => {
    expect(getWeightTier(1.4)).toBe("low");
  });
});
