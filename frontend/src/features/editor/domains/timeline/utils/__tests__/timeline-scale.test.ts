import { describe, expect, it } from "vitest";
import { getNextZoom, getPrevZoom, getZoomConfig, ZOOM_CONFIGS } from "../timeline-scale";

describe("getZoomConfig", () => {
  it("正確なズーム値でプリセットを返す", () => {
    expect(getZoomConfig(40).pixelsPerSecond).toBe(40);
  });

  it("最も近いプリセットを返す", () => {
    expect(getZoomConfig(35).pixelsPerSecond).toBe(40);
    expect(getZoomConfig(12).pixelsPerSecond).toBe(10);
  });

  it("最小値以下の場合は最小プリセットを返す", () => {
    expect(getZoomConfig(1).pixelsPerSecond).toBe(5);
  });

  it("最大値以上の場合は最大プリセットを返す", () => {
    expect(getZoomConfig(1000).pixelsPerSecond).toBe(320);
  });
});

describe("getNextZoom", () => {
  it("現在値がプリセットと一致する場合、次のレベルを返す", () => {
    expect(getNextZoom(5)).toBe(10);
    expect(getNextZoom(40)).toBe(80);
  });

  it("最大ズームの場合はそのまま返す", () => {
    expect(getNextZoom(320)).toBe(320);
  });

  it("プリセット間の値では適切に次のレベルを返す", () => {
    // 35 → closest is 40, next is 80
    expect(getNextZoom(35)).toBe(80);
  });

  it("プリセットより少し大きい場合、次のレベルに進む", () => {
    // 45 > 40 (closest), so return next = 80
    expect(getNextZoom(45)).toBe(80);
  });
});

describe("getPrevZoom", () => {
  it("現在値がプリセットと一致する場合、前のレベルを返す", () => {
    expect(getPrevZoom(80)).toBe(40);
    expect(getPrevZoom(320)).toBe(160);
  });

  it("最小ズームの場合はそのまま返す", () => {
    expect(getPrevZoom(5)).toBe(5);
  });

  it("プリセットより少し小さい場合、そのプリセットに戻る", () => {
    // 35 → closest is 40, 35 < 40 → return prev = 20
    expect(getPrevZoom(35)).toBe(20);
  });

  it("プリセットより少し大きい場合、そのプリセット値を返す", () => {
    // 45 > 40 (closest), so return 40
    expect(getPrevZoom(45)).toBe(40);
  });
});

describe("ZOOM_CONFIGS", () => {
  it("pixelsPerSecond が昇順に並んでいる", () => {
    for (let i = 1; i < ZOOM_CONFIGS.length; i++) {
      expect(ZOOM_CONFIGS[i]!.pixelsPerSecond).toBeGreaterThan(ZOOM_CONFIGS[i - 1]!.pixelsPerSecond);
    }
  });
});
