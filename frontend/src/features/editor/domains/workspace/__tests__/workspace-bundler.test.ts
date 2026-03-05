import { describe, expect, it } from "vitest";

import { collectThemeBlocks, stripTailwindDirectives } from "../services/workspace-bundler";

describe("collectThemeBlocks", () => {
  it("@theme ブロックを抽出する", () => {
    const css = `@import "tailwindcss";
@theme {
  --color-bg: #0b1020;
}
.foo { color: red; }`;

    const result = collectThemeBlocks(css);
    expect(result).toContain("@theme");
    expect(result).toContain("--color-bg: #0b1020");
    expect(result).not.toContain(".foo");
    expect(result).not.toContain("@import");
  });

  it("@theme がない場合は空文字を返す", () => {
    const result = collectThemeBlocks(".foo { color: red; }");
    expect(result).toBe("");
  });

  it("ネストされた中括弧を含む @theme も正しく抽出する", () => {
    const css = `@theme {
  --color-bg: #0b1020;
  /* nested comment { } */
}`;
    const result = collectThemeBlocks(css);
    expect(result).toContain("--color-bg: #0b1020");
  });
});

describe("stripTailwindDirectives", () => {
  it("@theme を :root に変換し、@import tailwindcss を除去する", () => {
    const css = `@import "tailwindcss";
@theme { --color-bg: #000; }
.foo { color: red; }`;

    const result = stripTailwindDirectives(css);
    expect(result).not.toContain("@theme");
    expect(result).not.toContain("@import");
    expect(result).toContain(":root");
    expect(result).toContain("--color-bg: #000");
    expect(result).toContain(".foo { color: red; }");
  });

  it("他の @import は維持する", () => {
    const css = `@import "tailwindcss";
@import url("other.css");
.bar { display: flex; }`;

    const result = stripTailwindDirectives(css);
    expect(result).not.toContain("tailwindcss");
    expect(result).toContain("@import url(\"other.css\")");
  });

  it("ディレクティブなしの CSS はそのまま返す", () => {
    const css = ".foo { color: red; }";
    const result = stripTailwindDirectives(css);
    expect(result).toBe(css);
  });
});
