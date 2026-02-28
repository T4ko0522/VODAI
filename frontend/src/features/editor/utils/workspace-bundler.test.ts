import { describe, expect, it } from "vitest";

import { collectThemeBlocks, scopeGlobalCss, stripTailwindDirectives } from "./workspace-bundler";

const SCOPE = "[data-vodai-preview-root=\"workspace\"]";

describe("scopeGlobalCss", () => {
  it("@layer theme 内の :root, :host をスコープセレクタに置換する", () => {
    const input = "@layer theme { :root, :host { --color-white: #fff; --spacing-1: 0.25rem; } }";
    const result = scopeGlobalCss(input);

    expect(result).toContain(`${SCOPE}`);
    expect(result).not.toContain(":root");
    expect(result).not.toContain(":host");
    expect(result).toContain("--color-white: #fff");
  });

  it("@layer base 内のグローバルセレクタをスコーピングする", () => {
    const input = "@layer base { *, ::before, ::after { box-sizing: border-box; } }";
    const result = scopeGlobalCss(input);

    expect(result).toContain(`${SCOPE} *`);
    expect(result).toContain("box-sizing: border-box");
  });

  it("@layer utilities 内のユーティリティクラスをスコーピングする", () => {
    const input = "@layer utilities { .flex { display: flex; } .text-white { color: white; } }";
    const result = scopeGlobalCss(input);

    expect(result).toContain(`${SCOPE} .flex`);
    expect(result).toContain(`${SCOPE} .text-white`);
    expect(result).toContain("display: flex");
    expect(result).toContain("color: white");
  });

  it(":root 単体セレクタをスコープセレクタに置換する", () => {
    const input = ":root { --bg: #000; }";
    const result = scopeGlobalCss(input);

    expect(result).toMatch(/\[data-vodai-preview-root="workspace"\]\s*\{\s*--bg:\s*#000\s*;/);
    expect(result).not.toContain(":root");
  });

  it(":host 単体セレクタをスコープセレクタに置換する", () => {
    const input = ":host { --fg: #fff; }";
    const result = scopeGlobalCss(input);

    expect(result).toContain(`${SCOPE}`);
    expect(result).not.toContain(":host");
    expect(result).toContain("--fg: #fff");
  });

  it("Tailwind v4 の典型的出力を正しくスコーピングする", () => {
    const input = [
      "@layer theme { :root, :host { --color-white: #fff; --color-black: #000; } }",
      "@layer base { *, ::before, ::after { box-sizing: border-box; border: 0 solid; } }",
      "@layer utilities { .flex { display: flex; } .items-center { align-items: center; } .text-white { color: var(--color-white); } }",
    ].join("\n");

    const result = scopeGlobalCss(input);

    // theme layer: :root, :host → scoped
    expect(result).not.toContain(":root");
    expect(result).not.toContain(":host");

    // base layer: scoped
    expect(result).toContain(`${SCOPE} *`);

    // utilities layer: scoped
    expect(result).toContain(`${SCOPE} .flex`);
    expect(result).toContain(`${SCOPE} .items-center`);
    expect(result).toContain(`${SCOPE} .text-white`);
  });

  it("@media 内のルールもスコーピングする", () => {
    const input = "@media (min-width: 768px) { .md\\:flex { display: flex; } }";
    const result = scopeGlobalCss(input);

    expect(result).toContain(`${SCOPE} .md\\:flex`);
  });

  it("既にスコープ済みのセレクタは二重スコーピングしない", () => {
    const input = `${SCOPE} .foo { color: red; }`;
    const result = scopeGlobalCss(input);

    // Should not have double scope
    const doubleScope = `${SCOPE} ${SCOPE}`;
    expect(result).not.toContain(doubleScope);
  });
});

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
