// @vitest-environment jsdom

import type { WorkspaceFile } from "../state/workspace-store";

import { describe, expect, it } from "vitest";

import {
  buildWorkspace,
  collectThemeBlocks,
  getWorkspaceBuildCacheStatsForTest,
  resetWorkspaceBuildCacheForTest,
  stripTailwindDirectives,
} from "../services/workspace-bundler";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeWorkspaceFiles(overrides?: Partial<Record<string, string>>): Map<string, WorkspaceFile> {
  const defaults: Record<string, { content: string, language: string }> = {
    "package.json": {
      content: JSON.stringify({
        name: "test-workspace",
        dependencies: {
          react: "^18.3.1",
          remotion: "^4.0.0",
          tailwindcss: "^4.0.0",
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
    "src/Root.tsx": {
      content: `import { Composition } from "./Composition";

export const Root = () => {
  return <Composition />;
};`,
      language: "typescript",
    },
    "src/index.tsx": {
      content: `import { registerRoot } from "remotion";
import { Root } from "./Root";

registerRoot(Root);`,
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

// ---------------------------------------------------------------------------
// A. buildWorkspace — collectedStyles の検証
// ---------------------------------------------------------------------------

describe("buildWorkspace — collectedStyles", () => {
  it("index.tsx が registerRoot() を呼んでもビルドが成功する", () => {
    const files = makeWorkspaceFiles();
    const result = buildWorkspace(files);

    expect(result.error).toBeNull();
    expect(result.Component).not.toBeNull();
  });

  it("ビルド後に global.css が collectedStyles に含まれる", () => {
    const files = makeWorkspaceFiles();
    const result = buildWorkspace(files);

    expect(result.error).toBeNull();
    expect(result.Component).not.toBeNull();

    const globalStyle = result.collectedStyles.find(s => s.path === "src/styles/global.css");
    expect(globalStyle).toBeDefined();
    // :root block (not inside @theme) should still be present
    expect(globalStyle!.css).toContain("--color-surface: #182342");
    // @theme variables are converted to :root and also present
    expect(globalStyle!.css).toContain("--color-bg: #0b1020");
  });

  it("collectedStyles 内の CSS から @theme が :root に変換され、@import が除去されている", () => {
    const files = makeWorkspaceFiles();
    const result = buildWorkspace(files);

    const globalStyle = result.collectedStyles.find(s => s.path === "src/styles/global.css");
    expect(globalStyle).toBeDefined();
    expect(globalStyle!.css).not.toContain("@theme");
    expect(globalStyle!.css).not.toContain("@import");
    expect(globalStyle!.css).toContain("--color-bg: #0b1020");
  });

  it("CSS 変数の値を変更して再ビルドすると collectedStyles が更新される", () => {
    const files1 = makeWorkspaceFiles();
    const result1 = buildWorkspace(files1);
    expect(result1.error).toBeNull();

    const style1 = result1.collectedStyles.find(s => s.path === "src/styles/global.css");
    expect(style1!.css).toContain("--color-surface: #182342");

    // 2回目のビルド: --color-surface を変更
    const files2 = makeWorkspaceFiles({
      "src/styles/global.css": ":root { --color-surface: #ff0000; }",
    });
    const result2 = buildWorkspace(files2);
    expect(result2.error).toBeNull();

    const style2 = result2.collectedStyles.find(s => s.path === "src/styles/global.css");
    expect(style2!.css).toContain("--color-surface: #ff0000");
    expect(style2!.css).not.toContain("--color-surface: #182342");
  });

  it("再ビルドしても collectedStyles に重複がない", () => {
    const files = makeWorkspaceFiles();

    const result1 = buildWorkspace(files);
    const result2 = buildWorkspace(files);

    const globalStyles1 = result1.collectedStyles.filter(s => s.path === "src/styles/global.css");
    const globalStyles2 = result2.collectedStyles.filter(s => s.path === "src/styles/global.css");
    expect(globalStyles1.length).toBe(1);
    expect(globalStyles2.length).toBe(1);
  });

  it("同一入力で再ビルドした場合はキャッシュを利用する", () => {
    resetWorkspaceBuildCacheForTest();
    const files = makeWorkspaceFiles();

    buildWorkspace(files);
    const firstStats = getWorkspaceBuildCacheStatsForTest();
    expect(firstStats.transpileCacheMisses).toBeGreaterThan(0);
    expect(firstStats.executionCacheMisses).toBeGreaterThan(0);

    buildWorkspace(files);
    const secondStats = getWorkspaceBuildCacheStatsForTest();
    // 同一入力なので実行キャッシュがヒットし、トランスパイルもスキップされる
    expect(secondStats.executionCacheHits).toBeGreaterThan(0);
    expect(secondStats.executionCacheMisses).toBe(0);
    expect(secondStats.transpileCacheMisses).toBe(0);
  });

  it("1ファイル変更時はそのファイルのみ再トランスパイルされる", () => {
    resetWorkspaceBuildCacheForTest();
    const files1 = makeWorkspaceFiles();
    buildWorkspace(files1);

    const files2 = makeWorkspaceFiles({
      "src/Composition.tsx": `import { AbsoluteFill } from "remotion";
import "./styles/global.css";

export const Composition = () => (
  <AbsoluteFill className="flex justify-center items-center bg-bg">
    <h1 className="text-text text-6xl font-bold">Hello Cache</h1>
  </AbsoluteFill>
);`,
    });
    buildWorkspace(files2);
    const stats = getWorkspaceBuildCacheStatsForTest();

    expect(stats.transpileCacheMisses).toBe(1);
    expect(stats.transpileCacheHits).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// B. buildWorkspace — tailwindConfig の検証
// ---------------------------------------------------------------------------

describe("buildWorkspace — tailwindConfig", () => {
  it("tailwindcss が package.json にある場合 enabled が true", () => {
    const files = makeWorkspaceFiles();
    const result = buildWorkspace(files);

    expect(result.tailwindConfig.enabled).toBe(true);
    expect(result.tailwindConfig.cdnUrl).toContain("cdn.jsdelivr.net/npm/@tailwindcss/browser");
  });

  it("tailwindConfig.themeCSS に @theme ブロックが含まれる", () => {
    const files = makeWorkspaceFiles();
    const result = buildWorkspace(files);

    expect(result.tailwindConfig.themeCSS).toContain("@theme");
    expect(result.tailwindConfig.themeCSS).toContain("--color-bg: #0b1020");
  });

  it("@theme の内容を変更して再ビルドすると tailwindConfig.themeCSS が更新される", () => {
    const files1 = makeWorkspaceFiles();
    const result1 = buildWorkspace(files1);
    expect(result1.tailwindConfig.themeCSS).toContain("--color-bg: #0b1020");

    const files2 = makeWorkspaceFiles({
      "src/styles/global.css": `@import "tailwindcss";

@theme {
  --color-bg: #ff0000;
  --color-text: #e8ecf8;
}`,
    });
    const result2 = buildWorkspace(files2);
    expect(result2.tailwindConfig.themeCSS).toContain("--color-bg: #ff0000");
  });

  it("package.json から tailwindcss を削除すると enabled が false になる", () => {
    const filesWithoutTw = makeWorkspaceFiles({
      "package.json": JSON.stringify({
        name: "test-workspace",
        dependencies: { react: "^18.3.1", remotion: "^4.0.0" },
      }),
    });
    const result = buildWorkspace(filesWithoutTw);

    expect(result.tailwindConfig.enabled).toBe(false);
    expect(result.tailwindConfig.themeCSS).toBe("");
  });
});

// ---------------------------------------------------------------------------
// C. collectThemeBlocks — @theme 抽出テスト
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
    const css = ":root { --color-bg: #0b1020; }";
    const result = collectThemeBlocks(css);
    expect(result).toBe("");
  });
});

// ---------------------------------------------------------------------------
// D. stripTailwindDirectives — ディレクティブ除去テスト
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
    const css = ":root { --bg: #000; } .foo { color: red; }";
    const result = stripTailwindDirectives(css);
    expect(result).toBe(css);
  });
});

// ---------------------------------------------------------------------------
// E. CSS ファイルなしでのビルド検証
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

    const result = buildWorkspace(files);

    expect(result.error).toBeNull();
    expect(result.Component).not.toBeNull();
    expect(result.collectedStyles).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// F. staticFile() — workspace public/ バイナリファイル解決
// ---------------------------------------------------------------------------

describe("buildWorkspace — staticFile() 解決", () => {
  it("staticFile() が workspace の public/ バイナリファイルの dataUrl を返す", () => {
    const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const files = makeWorkspaceFiles({
      "src/Composition.tsx": `import { AbsoluteFill, staticFile } from "remotion";

export const Composition = () => {
  const url = staticFile("media/test.png");
  return (
    <AbsoluteFill>
      <img src={url} />
    </AbsoluteFill>
  );
};`,
    });
    // バイナリファイルを追加
    files.set("public/media/test.png", {
      path: "public/media/test.png",
      content: "",
      language: "binary",
      dataUrl,
      mimeType: "image/png",
    });

    const result = buildWorkspace(files);
    expect(result.error).toBeNull();
    expect(result.Component).not.toBeNull();
  });

  it("存在しない public/ パスの場合は元の staticFile にフォールバックする", () => {
    const files = makeWorkspaceFiles({
      "src/Composition.tsx": `import { AbsoluteFill, staticFile } from "remotion";

export const Composition = () => {
  const url = staticFile("media/missing.png");
  return (
    <AbsoluteFill>
      <img src={url} />
    </AbsoluteFill>
  );
};`,
    });

    const result = buildWorkspace(files);
    // ビルド自体は成功する（staticFile はフォールバックする）
    expect(result.error).toBeNull();
    expect(result.Component).not.toBeNull();
  });
});
