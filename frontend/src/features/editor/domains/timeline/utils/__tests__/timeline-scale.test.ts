import { describe, expect, it } from "vitest";
import {
  getNextZoom,
  getPrevZoom,
  getTimelineContentWidth,
  getZoomAnchoredScrollLeft,
  getZoomConfig,
  getZoomToFit,
  MAX_TIMELINE_ZOOM,
  MIN_TIMELINE_ZOOM,
  ZOOM_CONFIGS,
} from "../timeline-scale";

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

describe("getTimelineContentWidth", () => {
  it("duration と clip 終端と最小幅から実描画幅を計算する", () => {
    expect(getTimelineContentWidth({ duration: 30, maxClipEnd: 100, zoom: 40 })).toBe(4500);
    expect(getTimelineContentWidth({ duration: 250, maxClipEnd: 1, zoom: 10 })).toBe(2500);
    expect(getTimelineContentWidth({ duration: 1, maxClipEnd: 1, zoom: 10 })).toBe(2000);
  });
});

describe("getZoomToFit", () => {
  it("コンテンツ全長が表示幅に収まる px/秒 を返す", () => {
    expect(getZoomToFit({ contentDuration: 10, viewportWidth: 800 })).toBe(80);
    expect(getZoomToFit({ contentDuration: 60, viewportWidth: 1200 })).toBe(20);
  });

  it("最小/最大ズームにクランプする", () => {
    expect(getZoomToFit({ contentDuration: 1000, viewportWidth: 800 })).toBe(MIN_TIMELINE_ZOOM);
    expect(getZoomToFit({ contentDuration: 1, viewportWidth: 800 })).toBe(MAX_TIMELINE_ZOOM);
  });

  it("コンテンツ長または表示幅が 0 以下なら null を返す", () => {
    expect(getZoomToFit({ contentDuration: 0, viewportWidth: 800 })).toBeNull();
    expect(getZoomToFit({ contentDuration: 10, viewportWidth: 0 })).toBeNull();
  });
});

describe("getZoomAnchoredScrollLeft", () => {
  it("再生ヘッドの画面上の位置を維持する", () => {
    expect(getZoomAnchoredScrollLeft({
      currentTime: 10,
      oldZoom: 40,
      newZoom: 80,
      scrollLeft: 300,
      clientWidth: 500,
      duration: 30,
      maxClipEnd: 0,
    })).toBe(700);
  });

  it("補正結果が負になる場合は 0 にクランプする", () => {
    expect(getZoomAnchoredScrollLeft({
      currentTime: 10,
      oldZoom: 80,
      newZoom: 10,
      scrollLeft: 0,
      clientWidth: 500,
      duration: 100,
      maxClipEnd: 0,
    })).toBe(0);
  });

  it("全幅がビューポート内に収まる場合は 0 を返す", () => {
    expect(getZoomAnchoredScrollLeft({
      currentTime: 10,
      oldZoom: 80,
      newZoom: 10,
      scrollLeft: 600,
      clientWidth: 500,
      duration: 30,
      maxClipEnd: 0,
    })).toBe(0);
  });

  it("contentWidth 判定にクリップ終端を含める", () => {
    expect(getZoomAnchoredScrollLeft({
      currentTime: 10,
      oldZoom: 40,
      newZoom: 10,
      scrollLeft: 450,
      clientWidth: 500,
      duration: 30,
      maxClipEnd: 100,
    })).toBe(150);
  });
});
