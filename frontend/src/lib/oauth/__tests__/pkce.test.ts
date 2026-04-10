import { describe, expect, it } from "vitest";
import { generateCodeChallenge, generateCodeVerifier, generateState, verifyState } from "../pkce";

describe("generateCodeVerifier", () => {
  it("base64url 文字のみで構成される", () => {
    const verifier = generateCodeVerifier();
    expect(verifier).toMatch(/^[\w\-]+$/);
  });

  it("43文字以上の長さを持つ", () => {
    const verifier = generateCodeVerifier();
    expect(verifier.length).toBeGreaterThanOrEqual(43);
  });

  it("呼び出しごとに異なる値を返す", () => {
    const v1 = generateCodeVerifier();
    const v2 = generateCodeVerifier();
    expect(v1).not.toBe(v2);
  });
});

describe("generateCodeChallenge", () => {
  it("base64url 文字のみで構成される", () => {
    const verifier = generateCodeVerifier();
    const challenge = generateCodeChallenge(verifier);
    expect(challenge).toMatch(/^[\w\-]+$/);
  });

  it("同じ verifier から同じ challenge を生成する", () => {
    const verifier = generateCodeVerifier();
    const c1 = generateCodeChallenge(verifier);
    const c2 = generateCodeChallenge(verifier);
    expect(c1).toBe(c2);
  });

  it("異なる verifier からは異なる challenge を生成する", () => {
    const c1 = generateCodeChallenge("verifier-a");
    const c2 = generateCodeChallenge("verifier-b");
    expect(c1).not.toBe(c2);
  });
});

describe("generateState", () => {
  it("base64url 文字のみで構成される", () => {
    const state = generateState();
    expect(state).toMatch(/^[\w\-]+$/);
  });

  it("呼び出しごとに異なる値を返す", () => {
    const s1 = generateState();
    const s2 = generateState();
    expect(s1).not.toBe(s2);
  });
});

describe("verifyState", () => {
  it("同じ文字列で true を返す", () => {
    const state = generateState();
    expect(verifyState(state, state)).toBe(true);
  });

  it("異なる文字列で false を返す", () => {
    expect(verifyState("abc", "xyz")).toBe(false);
  });

  it("stored が undefined の場合は false を返す", () => {
    expect(verifyState(undefined, "abc")).toBe(false);
  });

  it("received が null の場合は false を返す", () => {
    expect(verifyState("abc", null)).toBe(false);
  });

  it("両方 undefined/null の場合は false を返す", () => {
    expect(verifyState(undefined, null)).toBe(false);
  });

  it("長さが異なる場合は false を返す", () => {
    expect(verifyState("short", "a-much-longer-string")).toBe(false);
  });
});
