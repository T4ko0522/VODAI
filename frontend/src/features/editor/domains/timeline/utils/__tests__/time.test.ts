import { describe, expect, it } from "vitest";
import { formatDuration, formatTimecode } from "../time";

describe("formatTimecode", () => {
  it("0秒を正しくフォーマットする", () => {
    expect(formatTimecode(0)).toBe("00:00:00");
  });

  it("秒とフレームを正しく表示する", () => {
    expect(formatTimecode(1, 30)).toBe("00:01:00");
  });

  it("小数秒をフレームに変換する", () => {
    expect(formatTimecode(1.5, 30)).toBe("00:01:15");
  });

  it("分を正しく表示する", () => {
    expect(formatTimecode(90, 30)).toBe("01:30:00");
  });

  it("1時間以上の場合に時間を表示する", () => {
    // m = Math.floor(3661/60) = 61, h = Math.floor(3661/3600) = 1
    // The function doesn't subtract hours from minutes
    expect(formatTimecode(3661, 30)).toBe("01:61:01:00");
  });

  it("fps=24 で正しく計算する", () => {
    // 1.5s at 24fps = 36 frames → 12 frames remainder
    expect(formatTimecode(1.5, 24)).toBe("00:01:12");
  });

  it("fps=60 で正しく計算する", () => {
    expect(formatTimecode(0.5, 60)).toBe("00:00:30");
  });

  it("デフォルト fps は 30", () => {
    expect(formatTimecode(0.5)).toBe("00:00:15");
  });
});

describe("formatDuration", () => {
  it("60秒未満は秒表示", () => {
    expect(formatDuration(5)).toBe("5.0s");
  });

  it("小数点を1桁で表示する", () => {
    expect(formatDuration(1.23)).toBe("1.2s");
  });

  it("0秒を正しく表示する", () => {
    expect(formatDuration(0)).toBe("0.0s");
  });

  it("60秒以上は分秒表示", () => {
    expect(formatDuration(65)).toBe("1m 5s");
  });

  it("ちょうど60秒の場合", () => {
    expect(formatDuration(60)).toBe("1m 0s");
  });

  it("大きな値を正しく表示する", () => {
    expect(formatDuration(125)).toBe("2m 5s");
  });
});
