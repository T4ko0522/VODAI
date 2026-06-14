// decay.ts の純関数テスト (2_plan.md §3: D-01〜D-10)
import { describe, expect, it } from "vitest";
import {
  calculateEffectiveWeight,
  PREFERENCE_DECAY_LAMBDA,
} from "./decay";

const ONE_DAY_MS = 1000 * 60 * 60 * 24;
const FIXED_NOW = new Date("2026-04-23T12:34:56.000Z");

describe("calculateEffectiveWeight", () => {
  // D-01: days=0 のとき effective === weight
  it("D-01: days=0 (updated_at=now) のとき effective_weight は weight と等しい", () => {
    const weight = 2.0;
    const effective = calculateEffectiveWeight(weight, FIXED_NOW, FIXED_NOW);
    expect(effective).toBeCloseTo(weight, 10);
  });

  // D-02: days=69 (半減期) で effective ≈ weight * 0.5
  it("D-02: days=69 (半減期) のとき effective_weight は weight の約 0.5 倍になる", () => {
    const weight = 2.0;
    const updatedAt = new Date(FIXED_NOW.getTime() - 69 * ONE_DAY_MS);
    const effective = calculateEffectiveWeight(weight, updatedAt, FIXED_NOW);
    // exp(-0.01 * 69) ≈ 0.499, 誤差1%以内
    expect(effective).toBeCloseTo(weight * Math.exp(-PREFERENCE_DECAY_LAMBDA * 69), 3);
    expect(effective).toBeGreaterThan(weight * 0.49);
    expect(effective).toBeLessThan(weight * 0.51);
  });

  // D-03: updated_at が未来 (時計戻り) のとき days=0 にclampされる
  it("D-03: updated_at が未来日時 (時計戻り) のとき effective_weight は weight と等しい", () => {
    const weight = 3.0;
    const futureDate = new Date(FIXED_NOW.getTime() + 10 * ONE_DAY_MS);
    const effective = calculateEffectiveWeight(weight, futureDate, FIXED_NOW);
    expect(effective).toBeCloseTo(weight, 10);
  });

  // D-04: weight=0.1 (下限) でも 0 < effective <= weight
  it("D-04: weight=0.1 (下限) のとき 0 < effective_weight <= 0.1", () => {
    const weight = 0.1;
    const updatedAt = new Date(FIXED_NOW.getTime() - 100 * ONE_DAY_MS);
    const effective = calculateEffectiveWeight(weight, updatedAt, FIXED_NOW);
    expect(effective).toBeGreaterThan(0);
    expect(effective).toBeLessThanOrEqual(weight);
  });

  // D-05: weight=100.0 (上限) でも 0 < effective <= weight
  it("D-05: weight=100.0 (上限) のとき 0 < effective_weight <= 100.0", () => {
    const weight = 100.0;
    const updatedAt = new Date(FIXED_NOW.getTime() - 30 * ONE_DAY_MS);
    const effective = calculateEffectiveWeight(weight, updatedAt, FIXED_NOW);
    expect(effective).toBeGreaterThan(0);
    expect(effective).toBeLessThanOrEqual(weight);
  });

  // D-06: ISO 8601 UTC "Z" 付き文字列入力
  it("D-06: ISO 8601 UTC 'Z' 付き文字列を正しくパースする", () => {
    const weight = 5.0;
    const isoZ = "2026-04-23T12:34:56.000Z";
    const now = new Date("2026-04-24T12:34:56.000Z"); // 1 日後
    const effective = calculateEffectiveWeight(weight, isoZ, now);
    const expected = weight * Math.exp(-PREFERENCE_DECAY_LAMBDA * 1);
    expect(effective).toBeCloseTo(expected, 5);
  });

  // D-07: ISO 8601 "+00:00" 形式 (Supabase が返す形式)
  it("D-07: Supabase 形式 '2026-04-23 12:34:56+00' を正しくパースする", () => {
    const weight = 5.0;
    // Supabase が返す スペース区切り + +00 形式
    const supabaseFormat = "2026-04-23 12:34:56+00";
    const now = new Date("2026-04-24T12:34:56.000Z"); // 1 日後
    const effective = calculateEffectiveWeight(weight, supabaseFormat, now);
    const expected = weight * Math.exp(-PREFERENCE_DECAY_LAMBDA * 1);
    expect(effective).toBeCloseTo(expected, 5);
  });

  // D-08: Date インスタンス直渡しでも同じ結果
  it("D-08: Date インスタンスを渡しても文字列と同じ結果になる", () => {
    const weight = 3.0;
    const updatedAtDate = new Date("2026-04-13T12:34:56.000Z"); // 10 日前
    const updatedAtStr = "2026-04-13T12:34:56.000Z";
    const effectiveFromDate = calculateEffectiveWeight(weight, updatedAtDate, FIXED_NOW);
    const effectiveFromStr = calculateEffectiveWeight(weight, updatedAtStr, FIXED_NOW);
    expect(effectiveFromDate).toBeCloseTo(effectiveFromStr, 10);
  });

  // D-09: λ=0.01, days=30 の独立ケース (M6: CXR3T-03 対応)
  // λ が内部定数のため注入不可。代わりに days=30 で exp(-0.01*30) ≈ 0.741 となる
  // 具体的な計算結果を検証することで D-01 (days=0) との重複を解消する
  it("D-09: days=30 のとき effective_weight ≈ weight * exp(-0.01 * 30) ≈ 0.741 * weight", () => {
    const weight = 10.0;
    const updatedAt = new Date(FIXED_NOW.getTime() - 30 * ONE_DAY_MS);
    const effective = calculateEffectiveWeight(weight, updatedAt, FIXED_NOW);
    const expected = weight * Math.exp(-PREFERENCE_DECAY_LAMBDA * 30);
    expect(effective).toBeCloseTo(expected, 5);
    // exp(-0.01 * 30) ≈ 0.7408、0 < effective < weight であること
    expect(effective).toBeGreaterThan(weight * 0.73);
    expect(effective).toBeLessThan(weight * 0.76);
  });

  // D-10: 0 < effective <= weight の不変条件
  it("D-10: 任意の有効入力で 0 < effective_weight <= weight の不変条件を満たす", () => {
    const cases = [
      { weight: 1.0, days: 0 },
      { weight: 1.0, days: 100 },
      { weight: 50.0, days: 365 },
      { weight: 0.1, days: 1000 },
      { weight: 100.0, days: 1 },
    ];
    for (const { weight, days } of cases) {
      const updatedAt = new Date(FIXED_NOW.getTime() - days * ONE_DAY_MS);
      const effective = calculateEffectiveWeight(weight, updatedAt, FIXED_NOW);
      expect(effective).toBeGreaterThan(0);
      expect(effective).toBeLessThanOrEqual(weight);
    }
  });
});
