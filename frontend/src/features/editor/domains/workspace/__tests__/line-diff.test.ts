import type { LineDiffEntry } from "../services/line-diff";

import { describe, expect, it } from "vitest";
import { computeLineDiff } from "../services/line-diff";

describe("computeLineDiff", () => {
  it("同一コンテンツなら空配列を返す", () => {
    const result = computeLineDiff("hello\nworld", "hello\nworld");
    expect(result).toEqual([]);
  });

  it("末尾に行が追加された場合 added を返す", () => {
    const clean = "line1\nline2";
    const current = "line1\nline2\nline3";
    const result = computeLineDiff(clean, current);
    expect(result).toEqual<LineDiffEntry[]>([
      { type: "added", lineNumber: 3 },
    ]);
  });

  it("先頭に行が追加された場合 added を返す", () => {
    const clean = "line1\nline2";
    const current = "new\nline1\nline2";
    const result = computeLineDiff(clean, current);
    expect(result).toEqual<LineDiffEntry[]>([
      { type: "added", lineNumber: 1 },
    ]);
  });

  it("行が削除された場合 deleted を返す", () => {
    const clean = "line1\nline2\nline3";
    const current = "line1\nline3";
    const result = computeLineDiff(clean, current);
    expect(result).toEqual<LineDiffEntry[]>([
      { type: "deleted", lineNumber: 2 },
    ]);
  });

  it("行が変更された場合 modified を返す", () => {
    const clean = "line1\noriginal\nline3";
    const current = "line1\nmodified\nline3";
    const result = computeLineDiff(clean, current);
    expect(result).toEqual<LineDiffEntry[]>([
      { type: "modified", lineNumber: 2 },
    ]);
  });

  it("複数の追加・変更・削除が混在する場合", () => {
    const clean = "a\nb\nc\nd\ne";
    const current = "a\nB\nc\nf\ng";
    const result = computeLineDiff(clean, current);

    // b → B (modified), d → f (modified), e → g (modified) のいずれかのパターン
    // LCS は a, c — なので b→B は delete+insert=modified、d→f は modified、e→g は modified
    for (const entry of result) {
      expect(["added", "modified", "deleted"]).toContain(entry.type);
      expect(entry.lineNumber).toBeGreaterThanOrEqual(1);
    }
    // 少なくとも何らかの diff がある
    expect(result.length).toBeGreaterThan(0);
  });

  it("空文字列から内容が追加された場合", () => {
    const result = computeLineDiff("", "line1\nline2");
    expect(result).toEqual<LineDiffEntry[]>([
      { type: "added", lineNumber: 1 },
      { type: "added", lineNumber: 2 },
    ]);
  });

  it("内容がすべて削除された場合", () => {
    const result = computeLineDiff("line1\nline2", "");
    expect(result).toEqual<LineDiffEntry[]>([
      { type: "deleted", lineNumber: 1 },
      { type: "deleted", lineNumber: 1 },
    ]);
  });

  it("10,000 行超のファイルは空配列を返す", () => {
    const bigContent = Array.from({ length: 10_001 }, (_, i) => `line${i}`).join("\n");
    const result = computeLineDiff(bigContent, `${bigContent}\nextra`);
    expect(result).toEqual([]);
  });

  it("連続した変更行を正しく検出する", () => {
    const clean = "a\nb\nc";
    const current = "x\ny\nc";
    const result = computeLineDiff(clean, current);
    // a→x, b→y は modified
    expect(result).toEqual<LineDiffEntry[]>([
      { type: "modified", lineNumber: 1 },
      { type: "modified", lineNumber: 2 },
    ]);
  });

  it("中間に行を挿入した場合", () => {
    const clean = "a\nc";
    const current = "a\nb\nc";
    const result = computeLineDiff(clean, current);
    expect(result).toEqual<LineDiffEntry[]>([
      { type: "added", lineNumber: 2 },
    ]);
  });
});
