import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatDuration,
  formatTokens,
  toUsageMetrics,
} from "./usageFormat";

describe("formatTokens", () => {
  it("1000 未満はそのまま", () => {
    expect(formatTokens("0")).toBe("0");
    expect(formatTokens("999")).toBe("999");
  });

  it("千単位は K 表記", () => {
    expect(formatTokens("12345")).toBe("12.3K");
  });

  it("百万単位は M 表記", () => {
    expect(formatTokens("1200000")).toBe("1.2M");
  });
});

describe("formatDuration", () => {
  it("0 秒は 0:00", () => {
    expect(formatDuration("0")).toBe("0:00");
  });

  it("分:秒 にゼロ埋めする", () => {
    expect(formatDuration("90")).toBe("1:30");
    expect(formatDuration("61")).toBe("1:01");
  });

  it("60 分超も繰り上げ表示", () => {
    expect(formatDuration("3661")).toBe("61:01");
  });
});

describe("formatBytes", () => {
  it("0 バイトは 0.0 MB", () => {
    expect(formatBytes("0")).toBe("0.0 MB");
  });

  it("MB 換算", () => {
    expect(formatBytes(String(1024 * 1024 * 1.5))).toBe("1.5 MB");
  });

  it("1024MB 以上は GB 換算", () => {
    expect(formatBytes(String(1024 * 1024 * 1024 * 2))).toBe("2.00 GB");
  });

  it("bigint 級でも number 精度に依存せず換算する", () => {
    // 5 TiB = 5120 GiB。number の浮動小数を経由しないことを確認。
    const tiB = BigInt(1024) * BigInt(1024) * BigInt(1024) * BigInt(1024);
    const fiveTiB = (BigInt(5) * tiB).toString();
    expect(formatBytes(fiveTiB)).toBe("5120.00 GB");
  });
});

describe("toUsageMetrics", () => {
  it("0 件 (全 type \"0\") でも 4 メトリクスを返す", () => {
    const metrics = toUsageMetrics({
      llm_tokens: "0",
      render_seconds: "0",
      storage_bytes: "0",
      egress_bytes: "0",
    });
    expect(metrics).toHaveLength(4);
    expect(metrics.map(m => m.key)).toEqual([
      "llm_tokens",
      "render_seconds",
      "storage_bytes",
      "egress_bytes",
    ]);
    expect(metrics[0]!.value).toBe("0");
    expect(metrics[1]!.value).toBe("0:00");
  });

  it("値を整形して並べる", () => {
    const metrics = toUsageMetrics({
      llm_tokens: "12345",
      render_seconds: "90",
      storage_bytes: String(1024 * 1024 * 1.5),
      egress_bytes: String(1024 * 1024 * 1024 * 2),
    });
    expect(metrics[0]!.value).toBe("12.3K");
    expect(metrics[1]!.value).toBe("1:30");
    expect(metrics[2]!.value).toBe("1.5 MB");
    expect(metrics[3]!.value).toBe("2.00 GB");
  });
});
