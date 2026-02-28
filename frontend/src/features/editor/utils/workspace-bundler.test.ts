import { describe, expect, it } from "vitest";

import { scopeGlobalCss } from "./workspace-bundler";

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

  it("@import tailwindcss をフィルタする", () => {
    const input = "@import \"tailwindcss\";\n.foo { color: red; }";
    const result = scopeGlobalCss(input);

    expect(result).not.toContain("@import");
    expect(result).toContain(`${SCOPE} .foo`);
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
