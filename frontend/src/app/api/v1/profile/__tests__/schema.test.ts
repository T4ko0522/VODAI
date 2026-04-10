import { describe, expect, it } from "vitest";
import { formatPlan, PatchProfileRequestSchema } from "../schema";

describe("formatPlan", () => {
  it("free → Free", () => {
    expect(formatPlan("free")).toBe("Free");
  });

  it("pro → Pro", () => {
    expect(formatPlan("pro")).toBe("Pro");
  });

  it("enterprise → Enterprise", () => {
    expect(formatPlan("enterprise")).toBe("Enterprise");
  });

  it("不正な値は null を返す", () => {
    expect(formatPlan("invalid")).toBeNull();
    expect(formatPlan(null)).toBeNull();
    expect(formatPlan(undefined)).toBeNull();
    expect(formatPlan(123)).toBeNull();
  });
});

describe("PatchProfileRequestSchema", () => {
  it("有効な user_name を受け入れる", () => {
    const result = PatchProfileRequestSchema.safeParse({ user_name: "valid_user-1" });
    expect(result.success).toBe(true);
  });

  it("3文字未満の user_name を拒否する", () => {
    const result = PatchProfileRequestSchema.safeParse({ user_name: "ab" });
    expect(result.success).toBe(false);
  });

  it("20文字超の user_name を拒否する", () => {
    const result = PatchProfileRequestSchema.safeParse({ user_name: "a".repeat(21) });
    expect(result.success).toBe(false);
  });

  it("特殊文字を含む user_name を拒否する", () => {
    const result = PatchProfileRequestSchema.safeParse({ user_name: "user@name" });
    expect(result.success).toBe(false);
  });

  it("display_name は null を許可する", () => {
    const result = PatchProfileRequestSchema.safeParse({ display_name: null });
    expect(result.success).toBe(true);
  });

  it("空オブジェクトを許可する", () => {
    const result = PatchProfileRequestSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it("display_name が256文字超で拒否する", () => {
    const result = PatchProfileRequestSchema.safeParse({ display_name: "a".repeat(257) });
    expect(result.success).toBe(false);
  });
});
