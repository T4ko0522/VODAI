import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateOTP, getOTPExpiration, isOTPExpired } from "../otp";

describe("generateOTP", () => {
  it("デフォルトで6桁の数字文字列を返す", () => {
    const otp = generateOTP();
    expect(otp).toMatch(/^\d{6}$/);
    expect(Number(otp)).toBeGreaterThanOrEqual(100000);
    expect(Number(otp)).toBeLessThanOrEqual(999999);
  });

  it("指定した桁数の OTP を生成する", () => {
    const otp = generateOTP(4);
    expect(otp).toMatch(/^\d{4}$/);
    expect(Number(otp)).toBeGreaterThanOrEqual(1000);
    expect(Number(otp)).toBeLessThanOrEqual(9999);
  });
});

describe("getOTPExpiration", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("デフォルトで10分後の Date を返す", () => {
    vi.setSystemTime(new Date("2024-01-01T00:00:00Z"));
    const expiry = getOTPExpiration();
    expect(expiry.getTime()).toBe(new Date("2024-01-01T00:10:00Z").getTime());
  });

  it("指定した分数後の Date を返す", () => {
    vi.setSystemTime(new Date("2024-01-01T00:00:00Z"));
    const expiry = getOTPExpiration(5);
    expect(expiry.getTime()).toBe(new Date("2024-01-01T00:05:00Z").getTime());
  });
});

describe("isOTPExpired", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("期限内は false を返す", () => {
    vi.setSystemTime(new Date("2024-01-01T00:00:00Z"));
    const future = new Date("2024-01-01T00:10:00Z");
    expect(isOTPExpired(future)).toBe(false);
  });

  it("期限切れは true を返す", () => {
    vi.setSystemTime(new Date("2024-01-01T00:11:00Z"));
    const past = new Date("2024-01-01T00:10:00Z");
    expect(isOTPExpired(past)).toBe(true);
  });
});
