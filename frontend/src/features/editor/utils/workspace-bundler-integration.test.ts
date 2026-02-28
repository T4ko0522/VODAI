// @vitest-environment jsdom

import type { WorkspaceFile } from "../stores/workspace-store";
import type { BuildResult } from "./workspace-bundler";

import { afterEach, describe, expect, it } from "vitest";

import { buildWorkspace, collectThemeBlocks, scopeGlobalCss, stripTailwindDirectives } from "./workspace-bundler";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const SCOPE = "[data-vodai-preview-root=\"workspace\"]";
const STYLE_TAG_ATTR = "data-vodai-ws";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeWorkspaceFiles(overrides?: Partial<Record<string, string>>): Map<string, WorkspaceFile> {
  const defaults: Record<string, { content: string, language: string }> = {
    "package.json": {
      content: JSON.stringify({
        name: "test-workspace",
        dependencies: {
          "react": "^18.3.1",
          "remotion": "^4.0.0",
          "tailwindcss": "^4.0.0",
        },
      }),
      language: "json",
    },
    "src/Composition.tsx": {
      content: `import { AbsoluteFill } from "remotion";
import "./styles/global.css";

export const Composition = () => (
  <AbsoluteFill className="flex justify-center items-center bg-bg">
    <h1 className="text-text text-6xl font-bold">Hello</h1>
  </AbsoluteFill>
);`,
      language: "typescript",
    },
    "src/styles/global.css": {
      content: `@import "tailwindcss";

@theme {
  --color-bg: #0b1020;
  --color-text: #e8ecf8;
}

:root {
  --color-surface: #182342;
}`,
      language: "css",
    },
  };

  const files = new Map<string, WorkspaceFile>();
  for (const [path, config] of Object.entries(defaults)) {
    const content = overrides?.[path] ?? config.content;
    files.set(path, { path, content, language: config.language });
  }
  return files;
}

function getStyleTagByPath(path: string): HTMLStyleElement | null {
  return document.head.querySelector(`style[${STYLE_TAG_ATTR}="${path}"]`);
}

// ---------------------------------------------------------------------------
// State management — buildWorkspace の cleanup でモジュール状態をリセット
// ---------------------------------------------------------------------------

let lastCleanup: BuildResult["cleanup"] | null = null;

afterEach(() => {
  // buildWorkspace の cleanup を呼ぶことで
  // twActiveVersion / twCleanup / MutationObserver をリセット
  lastCleanup?.();
  lastCleanup = null;
  // 残留する style/script タグも除去
  document.head.querySelectorAll("style").forEach(el => el.remove());
  document.head.querySelectorAll("script").forEach(el => el.remove());
});

function build(files: Map<string, WorkspaceFile>): BuildResult {
  const result = buildWorkspace(files);
  lastCleanup = result.cleanup;
  return result;
}

// ---------------------------------------------------------------------------
// A. scopeGlobalCss — CSS 変数のスコーピング検証
// ---------------------------------------------------------------------------

describe("scopeGlobalCss — CSS 変数", () => {
  it(":root の CSS 変数がスコープセレクタに変換される", () => {
    const input = ":root { --color-bg: #0b1020; --color-text: #e8ecf8; }";
    const result = scopeGlobalCss(input);

    expect(result).toContain(SCOPE);
    expect(result).not.toContain(":root");
    expect(result).toContain("--color-bg: #0b1020");
    expect(result).toContain("--color-text: #e8ecf8");
  });

  it("CSS 変数の値を変更すると出力も変わる", () => {
    const original = ":root { --color-bg: #0b1020; }";
    const modified = ":root { --color-bg: #ff0000; }";

    const resultOriginal = scopeGlobalCss(original);
    const resultModified = scopeGlobalCss(modified);

    expect(resultOriginal).toContain("--color-bg: #0b1020");
    expect(resultModified).toContain("--color-bg: #ff0000");
    expect(resultOriginal).not.toEqual(resultModified);
  });

  it("複数の :root ブロックがあっても全てスコーピングされる", () => {
    const input = ":root { --a: 1; } .foo { color: red; } :root { --b: 2; }";
    const result = scopeGlobalCss(input);

    expect(result).not.toContain(":root");
    expect(result).toContain("--a: 1");
    expect(result).toContain("--b: 2");
    expect(result).toContain(`${SCOPE} .foo`);
  });

  it("CSS 変数を参照する var() はそのまま維持される", () => {
    const input = ".panel { background: var(--color-bg); color: var(--color-text); }";
    const result = scopeGlobalCss(input);

    expect(result).toContain("var(--color-bg)");
    expect(result).toContain("var(--color-text)");
    expect(result).toContain(`${SCOPE} .panel`);
  });
});

// ---------------------------------------------------------------------------
// B. buildWorkspace — CSS 注入の検証
// ---------------------------------------------------------------------------

describe("buildWorkspace — CSS スタイルタグ注入", () => {
  it("ビルド後に global.css のスタイルタグが head に注入される", () => {
    const files = makeWorkspaceFiles();
    const result = build(files);

    expect(result.error).toBeNull();
    expect(result.Component).not.toBeNull();

    const globalStyleTag = getStyleTagByPath("src/styles/global.css");
    expect(globalStyleTag).not.toBeNull();
    // :root block (not inside @theme) should still be present
    expect(globalStyleTag!.textContent).toContain("--color-surface: #182342");
    // @theme variables are converted to :root and also present
    expect(globalStyleTag!.textContent).toContain("--color-bg: #0b1020");
  });

  it("注入された CSS から @theme が :root に変換され、@import が除去されている", () => {
    const files = makeWorkspaceFiles();
    build(files);

    const globalStyleTag = getStyleTagByPath("src/styles/global.css");
    expect(globalStyleTag).not.toBeNull();
    expect(globalStyleTag!.textContent).not.toContain("@theme");
    expect(globalStyleTag!.textContent).not.toContain("@import");
    // @theme の変数は :root → スコープセレクタとして残る
    expect(globalStyleTag!.textContent).toContain("--color-bg: #0b1020");
  });

  it("注入された CSS 内の :root がスコープセレクタに変換されている", () => {
    const files = makeWorkspaceFiles();
    build(files);

    const globalStyleTag = getStyleTagByPath("src/styles/global.css");
    expect(globalStyleTag).not.toBeNull();
    expect(globalStyleTag!.textContent).not.toContain(":root");
    expect(globalStyleTag!.textContent).toContain(SCOPE);
  });

  it("CSS 変数の値を変更して再ビルドすると style タグの中身が更新される", () => {
    // 1回目のビルド
    const files1 = makeWorkspaceFiles();
    const result1 = build(files1);
    expect(result1.error).toBeNull();

    const tag1 = getStyleTagByPath("src/styles/global.css");
    expect(tag1).not.toBeNull();
    expect(tag1!.textContent).toContain("--color-surface: #182342");

    // 2回目のビルド: --color-surface を変更
    const files2 = makeWorkspaceFiles({
      "src/styles/global.css": `:root { --color-surface: #ff0000; }`,
    });
    const result2 = build(files2);
    expect(result2.error).toBeNull();

    const tag2 = getStyleTagByPath("src/styles/global.css");
    expect(tag2).not.toBeNull();
    expect(tag2!.textContent).toContain("--color-surface: #ff0000");
    expect(tag2!.textContent).not.toContain("--color-surface: #182342");
  });

  it("前回のスタイルタグがクリーンアップされ、重複しない", () => {
    const files = makeWorkspaceFiles();

    build(files);
    build(files);
    build(files);

    const globalTags = document.head.querySelectorAll(
      `style[${STYLE_TAG_ATTR}="src/styles/global.css"]`,
    );
    expect(globalTags.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// C. buildWorkspace — Tailwind scoped style タグのライフサイクル
// ---------------------------------------------------------------------------

describe("buildWorkspace — Tailwind スタイルタグ管理", () => {
  it("Tailwind の scoped style タグがビルド後に DOM に存在する", () => {
    const files = makeWorkspaceFiles();
    build(files);

    const twTag = getStyleTagByPath("tailwind");
    expect(twTag).not.toBeNull();
  });

  it("Tailwind CDN script タグがビルド後に DOM に存在する", () => {
    const files = makeWorkspaceFiles();
    build(files);

    const scriptTag = document.head.querySelector(
      `script[${STYLE_TAG_ATTR}="tailwind-script"]`,
    );
    expect(scriptTag).not.toBeNull();
    expect((scriptTag as HTMLScriptElement).src).toContain("cdn.jsdelivr.net/npm/@tailwindcss/browser");
  });

  it("Tailwind input style タグに @import と @theme が含まれている", () => {
    const files = makeWorkspaceFiles();
    build(files);

    const inputTag = getStyleTagByPath("tailwind-input");
    expect(inputTag).not.toBeNull();
    expect(inputTag!.textContent).toContain("@import \"tailwindcss\"");
    expect(inputTag!.textContent).toContain("@theme");
    expect(inputTag!.textContent).toContain("--color-bg: #0b1020");
  });

  it("再ビルドしても Tailwind scoped style タグは維持される", () => {
    const files = makeWorkspaceFiles();

    build(files);
    const twTag1 = getStyleTagByPath("tailwind");
    expect(twTag1).not.toBeNull();

    // 再ビルド（cleanup を呼ばずに直接 buildWorkspace）
    buildWorkspace(files);
    const twTag2 = getStyleTagByPath("tailwind");
    expect(twTag2).not.toBeNull();
  });

  it("Tailwind scoped style タグは再ビルドで重複しない", () => {
    const files = makeWorkspaceFiles();

    build(files);
    buildWorkspace(files);
    buildWorkspace(files);

    const twTags = document.head.querySelectorAll(
      `style[${STYLE_TAG_ATTR}="tailwind"]`,
    );
    expect(twTags.length).toBe(1);
  });

  it("@theme の内容を変更して再ビルドすると input style が更新される", () => {
    const files1 = makeWorkspaceFiles();
    build(files1);

    const inputTag1 = getStyleTagByPath("tailwind-input");
    expect(inputTag1!.textContent).toContain("--color-bg: #0b1020");

    // @theme の色を変更
    const files2 = makeWorkspaceFiles({
      "src/styles/global.css": `@import "tailwindcss";

@theme {
  --color-bg: #ff0000;
  --color-text: #e8ecf8;
}`,
    });
    buildWorkspace(files2);

    const inputTag2 = getStyleTagByPath("tailwind-input");
    expect(inputTag2!.textContent).toContain("--color-bg: #ff0000");
  });

  it("package.json から tailwindcss を削除するとクリーンアップされる", () => {
    const filesWithTw = makeWorkspaceFiles();
    build(filesWithTw);

    // tailwindcss を依存から削除
    const filesWithoutTw = makeWorkspaceFiles({
      "package.json": JSON.stringify({
        name: "test-workspace",
        dependencies: { "react": "^18.3.1", "remotion": "^4.0.0" },
      }),
    });
    lastCleanup = build(filesWithoutTw).cleanup;

    const twTag = getStyleTagByPath("tailwind");
    const scriptTag = document.head.querySelector(
      `script[${STYLE_TAG_ATTR}="tailwind-script"]`,
    );
    expect(twTag).toBeNull();
    expect(scriptTag).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// D. cleanupStyles vs setupTailwindBrowser の競合検証
// ---------------------------------------------------------------------------

describe("cleanupStyles — Tailwind 管理タグとの競合", () => {
  it("cleanupStyles は Tailwind 管理タグを削除すべきでない", () => {
    const files = makeWorkspaceFiles();
    build(files);

    const twTag = getStyleTagByPath("tailwind");
    const cssTag = getStyleTagByPath("src/styles/global.css");

    // global.css のタグは存在すべき
    expect(cssTag).not.toBeNull();

    // Tailwind の scoped output タグも存在すべき
    expect(twTag).not.toBeNull();

    // Tailwind の CDN script タグも存在すべき
    const scriptTag = document.head.querySelector(
      `script[${STYLE_TAG_ATTR}="tailwind-script"]`,
    );
    expect(scriptTag).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// E. collectThemeBlocks — @theme 抽出テスト
// ---------------------------------------------------------------------------

describe("collectThemeBlocks — @theme 抽出", () => {
  it("CSS から @theme ブロックを抽出する", () => {
    const css = `@import "tailwindcss";

@theme {
  --color-bg: #0b1020;
  --color-text: #e8ecf8;
}

.foo { color: red; }`;

    const result = collectThemeBlocks(css);
    expect(result).toContain("@theme");
    expect(result).toContain("--color-bg: #0b1020");
    expect(result).toContain("--color-text: #e8ecf8");
    expect(result).not.toContain(".foo");
  });

  it("複数の @theme ブロックを抽出する", () => {
    const css = `@theme {
  --color-bg: #0b1020;
}

.bar { display: flex; }

@theme {
  --color-text: #e8ecf8;
}`;

    const result = collectThemeBlocks(css);
    expect(result).toContain("--color-bg: #0b1020");
    expect(result).toContain("--color-text: #e8ecf8");
    expect(result).not.toContain(".bar");
  });

  it("@theme ブロックがない場合は空文字を返す", () => {
    const css = `:root { --color-bg: #0b1020; }`;
    const result = collectThemeBlocks(css);
    expect(result).toBe("");
  });
});

// ---------------------------------------------------------------------------
// F. stripTailwindDirectives — ディレクティブ除去テスト
// ---------------------------------------------------------------------------

describe("stripTailwindDirectives — ディレクティブ変換", () => {
  it("@theme を :root に変換し、@import tailwindcss を除去する", () => {
    const css = `@import "tailwindcss";

@theme {
  --color-bg: #0b1020;
}

:root { --color-surface: #182342; }
.foo { color: red; }`;

    const result = stripTailwindDirectives(css);
    expect(result).not.toContain("@theme");
    expect(result).not.toContain("@import");
    // @theme の変数は :root に変換されて残る
    expect(result).toContain(":root");
    expect(result).toContain("--color-bg: #0b1020");
    expect(result).toContain("--color-surface: #182342");
    expect(result).toContain(".foo { color: red; }");
  });

  it("@import 'tailwindcss' (single quotes) も除去する", () => {
    const css = `@import 'tailwindcss';
.bar { display: flex; }`;

    const result = stripTailwindDirectives(css);
    expect(result).not.toContain("@import");
    expect(result).toContain(".bar { display: flex; }");
  });

  it("ディレクティブがない CSS はそのまま返す", () => {
    const css = `:root { --bg: #000; } .foo { color: red; }`;
    const result = stripTailwindDirectives(css);
    expect(result).toBe(css);
  });
});

// ---------------------------------------------------------------------------
// G. CSS ファイルなしでのビルド検証
// ---------------------------------------------------------------------------

describe("buildWorkspace — CSS ファイルなし", () => {
  it("CSS import なしの Composition でもビルドが成功する", () => {
    const files = makeWorkspaceFiles({
      "src/Composition.tsx": `import { AbsoluteFill } from "remotion";
export const Composition = () => (
  <AbsoluteFill style={{ background: "#000" }}>
    <h1 style={{ color: "#fff" }}>No CSS</h1>
  </AbsoluteFill>
);`,
    });
    files.delete("src/styles/global.css");

    const result = build(files);

    expect(result.error).toBeNull();
    expect(result.Component).not.toBeNull();
  });
});
