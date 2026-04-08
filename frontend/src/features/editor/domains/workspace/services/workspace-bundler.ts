import type { WorkspaceFile } from "../state/workspace-store";

import * as RemotionCaptions from "@remotion/captions";
import * as RemotionGoogleFonts from "@remotion/google-fonts";
import * as RemotionMediaUtils from "@remotion/media-utils";
import * as RemotionMotionBlur from "@remotion/motion-blur";
import * as RemotionPlayer from "@remotion/player";
import * as RemotionThree from "@remotion/three";
import * as RemotionTransitions from "@remotion/transitions";
import * as FramerMotion from "framer-motion";
import * as GSAP from "gsap";
import * as React from "react";
import * as jsxDevRuntime from "react/jsx-dev-runtime";
import * as jsxRuntime from "react/jsx-runtime";
import * as Remotion from "remotion";
import { transform } from "sucrase";
import * as THREE from "three";

import { logEditorEvent } from "../../../shared/utils/editor-logger";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CollectedStyle = {
  path: string
  css: string
};

export type TailwindConfig = {
  enabled: boolean
  themeCSS: string
  cdnUrl: string
};

export type BuildResult = {
  Component: React.ComponentType<Record<string, unknown>> | null
  error: string | null
  collectedStyles: CollectedStyle[]
  tailwindConfig: TailwindConfig
};

export type BuildWorkspaceOptions = {
  projectId?: string | null
};

export type BuildCacheStats = {
  transpileCacheHits: number
  transpileCacheMisses: number
  cssCacheHits: number
  cssCacheMisses: number
  executionCacheHits: number
  executionCacheMisses: number
};

// ---------------------------------------------------------------------------
// Module-level ref for current build files (used by staticFile override)
// ---------------------------------------------------------------------------

let currentBuildFiles: Map<string, WorkspaceFile> | null = null;

// ---------------------------------------------------------------------------
// External module registry
// ---------------------------------------------------------------------------

const STATIC_MODULES: Record<string, Record<string, unknown>> = {
  "react": React as unknown as Record<string, unknown>,
  "react/jsx-runtime": jsxRuntime as unknown as Record<string, unknown>,
  "react/jsx-dev-runtime": jsxDevRuntime as unknown as Record<string, unknown>,
  // In the editor runtime we render directly with <Player>, so registerRoot must not run.
  // staticFile is overridden to resolve workspace public/ binary files via dataUrl.
  "remotion": {
    ...(Remotion as unknown as Record<string, unknown>),
    registerRoot: () => {},
    staticFile: (relativePath: string) => {
      const file = currentBuildFiles?.get(`public/${relativePath}`);
      if (file?.dataUrl)
        return file.dataUrl;
      return Remotion.staticFile(relativePath);
    },
  },
  "@remotion/player": RemotionPlayer as unknown as Record<string, unknown>,
  "@remotion/three": RemotionThree as unknown as Record<string, unknown>,
  "@remotion/motion-blur": RemotionMotionBlur as unknown as Record<string, unknown>,
  "@remotion/transitions": RemotionTransitions as unknown as Record<string, unknown>,
  "@remotion/captions": RemotionCaptions as unknown as Record<string, unknown>,
  "@remotion/media-utils": RemotionMediaUtils as unknown as Record<string, unknown>,
  "@remotion/google-fonts": RemotionGoogleFonts as unknown as Record<string, unknown>,
  "framer-motion": FramerMotion as unknown as Record<string, unknown>,
  "gsap": GSAP as unknown as Record<string, unknown>,
  "three": THREE as unknown as Record<string, unknown>,
  "tailwindcss": {} as Record<string, unknown>,
};

// ---------------------------------------------------------------------------
// Path resolution helpers
// ---------------------------------------------------------------------------

function normalizePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "")
    .trim();
}

function dirnamePath(path: string): string {
  const idx = path.lastIndexOf("/");
  return idx > 0 ? path.slice(0, idx) : "";
}

function joinPath(base: string, relative: string): string {
  const parts = (base ? `${base}/${relative}` : relative).split("/");
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === "..") {
      resolved.pop();
    }
    else if (part !== "." && part !== "") {
      resolved.push(part);
    }
  }
  return resolved.join("/");
}

const SCRIPT_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"];
const ALL_EXTENSIONS = [...SCRIPT_EXTENSIONS, ".css"];

function resolveModulePath(
  specifier: string,
  importerPath: string,
  files: Map<string, WorkspaceFile>,
  externalModules: Record<string, Record<string, unknown>>,
): string | null {
  // Bare specifier → external modules
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
    return externalModules[specifier] ? specifier : null;
  }

  // Relative path resolution
  const importerDir = dirnamePath(normalizePath(importerPath));
  const resolved = normalizePath(joinPath(importerDir, specifier));

  // Exact match
  if (files.has(resolved))
    return resolved;

  // Extension fallback
  for (const ext of ALL_EXTENSIONS) {
    const withExt = `${resolved}${ext}`;
    if (files.has(withExt))
      return withExt;
  }

  // Index fallback
  for (const ext of SCRIPT_EXTENSIONS) {
    const indexPath = `${resolved}/index${ext}`;
    if (files.has(indexPath))
      return indexPath;
  }

  return null;
}

// ---------------------------------------------------------------------------
// CSS processing
// ---------------------------------------------------------------------------

// Module-level style collector — reset on each build
let styleCollector: CollectedStyle[] = [];

function collectStyle(path: string, css: string): void {
  styleCollector.push({ path, css });
}

function shortHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36).slice(0, 6);
}

function contentHash(content: string): string {
  return `${content.length}:${shortHash(content)}`;
}

type CachedTranspiledModule = {
  hash: string
  code: string
};

type CachedCssModule = {
  hash: string
  exports: Record<string, unknown>
  collectedCss: string
};

const transpiledModuleCache = new Map<string, CachedTranspiledModule>();
const cssModuleCache = new Map<string, CachedCssModule>();

type CachedExecutionModule = {
  hash: string
  exports: Record<string, unknown>
  dependencies: string[]
};

const executionCache = new Map<string, CachedExecutionModule>();

let lastBuildCacheStats: BuildCacheStats = {
  transpileCacheHits: 0,
  transpileCacheMisses: 0,
  cssCacheHits: 0,
  cssCacheMisses: 0,
  executionCacheHits: 0,
  executionCacheMisses: 0,
};

function resetBuildCacheStats(): void {
  lastBuildCacheStats = {
    transpileCacheHits: 0,
    transpileCacheMisses: 0,
    cssCacheHits: 0,
    cssCacheMisses: 0,
    executionCacheHits: 0,
    executionCacheMisses: 0,
  };
}

function pruneBuildCaches(files: Map<string, WorkspaceFile>): void {
  const existingPaths = new Set(files.keys());
  for (const key of transpiledModuleCache.keys()) {
    if (!existingPaths.has(key)) {
      transpiledModuleCache.delete(key);
    }
  }
  for (const key of cssModuleCache.keys()) {
    if (!existingPaths.has(key)) {
      cssModuleCache.delete(key);
    }
  }
  for (const key of executionCache.keys()) {
    if (!existingPaths.has(key)) {
      executionCache.delete(key);
    }
  }
}

// ---------------------------------------------------------------------------
// Incremental execution — invalidation computation
// ---------------------------------------------------------------------------

function computeInvalidatedModules(files: Map<string, WorkspaceFile>): Set<string> {
  const invalidated = new Set<string>();

  // Detect changed or new files
  for (const [path, file] of files) {
    if (path.endsWith(".css"))
      continue;
    const cached = executionCache.get(path);
    if (!cached || cached.hash !== contentHash(file.content)) {
      invalidated.add(path);
    }
  }

  // Detect removed files
  for (const path of executionCache.keys()) {
    if (!files.has(path)) {
      invalidated.add(path);
    }
  }

  // CSS changes also invalidate their importers
  for (const [path, file] of files) {
    if (!path.endsWith(".css"))
      continue;
    const cached = cssModuleCache.get(path);
    if (!cached || cached.hash !== contentHash(file.content)) {
      invalidated.add(path);
    }
  }

  // Propagate invalidation through reverse dependencies
  const reverseDeps = new Map<string, string[]>();
  for (const [path, cached] of executionCache) {
    for (const dep of cached.dependencies) {
      const arr = reverseDeps.get(dep);
      if (arr) {
        arr.push(path);
      }
      else {
        reverseDeps.set(dep, [path]);
      }
    }
  }

  const queue = [...invalidated];
  while (queue.length > 0) {
    const current = queue.pop()!;
    const dependents = reverseDeps.get(current);
    if (dependents) {
      for (const dep of dependents) {
        if (!invalidated.has(dep)) {
          invalidated.add(dep);
          queue.push(dep);
        }
      }
    }
  }

  return invalidated;
}

// ---------------------------------------------------------------------------
// CSS module loading (shared helper)
// ---------------------------------------------------------------------------

function loadCssModule(
  resolved: string,
  file: WorkspaceFile,
): Record<string, unknown> {
  const hash = contentHash(file.content);
  const cachedCss = cssModuleCache.get(resolved);
  if (cachedCss && cachedCss.hash === hash) {
    lastBuildCacheStats.cssCacheHits++;
    collectStyle(resolved, cachedCss.collectedCss);
    return cachedCss.exports;
  }

  lastBuildCacheStats.cssCacheMisses++;
  const strippedCss = stripTailwindDirectives(file.content);
  let exports: Record<string, unknown>;
  let collectedCss = strippedCss;
  if (resolved.includes(".module.")) {
    const cssModule = processCssModules(strippedCss, resolved);
    collectedCss = cssModule.scopedCss;
    exports = { default: cssModule.classMap, __esModule: true };
  }
  else {
    exports = { default: {}, __esModule: true };
  }

  collectStyle(resolved, collectedCss);
  cssModuleCache.set(resolved, { hash, exports, collectedCss });
  return exports;
}

export function getWorkspaceBuildCacheStatsForTest(): BuildCacheStats {
  return { ...lastBuildCacheStats };
}

export function resetWorkspaceBuildCacheForTest(): void {
  transpiledModuleCache.clear();
  cssModuleCache.clear();
  executionCache.clear();
  resetBuildCacheStats();
}

// ---------------------------------------------------------------------------
// Tailwind helpers
// ---------------------------------------------------------------------------

function getTailwindMajorVersion(files: Map<string, WorkspaceFile>): number | null {
  const pkgFile = files.get("package.json");
  if (!pkgFile)
    return null;

  try {
    const pkg = JSON.parse(pkgFile.content) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    };
    const version = pkg.dependencies?.tailwindcss ?? pkg.devDependencies?.tailwindcss;
    if (!version)
      return null;

    const match = version.match(/(\d+)/);
    return match ? Number.parseInt(match[1], 10) : null;
  }
  catch {
    return null;
  }
}

/**
 * Collect all `@theme { ... }` blocks from CSS content.
 * Returns the concatenated theme blocks (without the `@theme` wrapper).
 */
export function collectThemeBlocks(css: string): string {
  const blocks: string[] = [];
  const re = /@theme\s*\{/g;
  let match = re.exec(css);

  while (match !== null) {
    const openIndex = match.index + match[0].length - 1; // index of '{'
    const closeIndex = findMatchingBrace(css, openIndex);
    if (closeIndex !== -1) {
      blocks.push(css.slice(match.index, closeIndex + 1));
    }
    match = re.exec(css);
  }

  return blocks.join("\n");
}

/**
 * Convert `@theme { ... }` blocks to `:root { ... }` and remove `@import "tailwindcss"` lines.
 *
 * `@theme` is a Tailwind v4 directive that the browser cannot interpret as plain CSS.
 * The Play CDN handles it separately via `<style type="text/tailwindcss">`.
 * However, the CSS custom properties defined inside `@theme` must remain available
 * immediately (e.g. for `.gradient-text` referencing `var(--color-accent)`),
 * so we convert `@theme` → `:root` instead of removing it entirely.
 */
export function stripTailwindDirectives(css: string): string {
  // Convert @theme { ... } → :root { ... }
  let result = css;
  const re = /@theme\s*\{/g;

  // Process from end to start to keep indices stable
  const ranges: Array<{ start: number, end: number, innerContent: string }> = [];
  let match = re.exec(result);
  while (match !== null) {
    const openIndex = match.index + match[0].length - 1;
    const closeIndex = findMatchingBrace(result, openIndex);
    if (closeIndex !== -1) {
      const innerContent = result.slice(openIndex + 1, closeIndex);
      ranges.push({ start: match.index, end: closeIndex + 1, innerContent });
    }
    match = re.exec(result);
  }

  for (let i = ranges.length - 1; i >= 0; i--) {
    result = `${result.slice(0, ranges[i].start)}:root {${ranges[i].innerContent}}${result.slice(ranges[i].end)}`;
  }

  // Remove @import "tailwindcss" lines
  result = result.replace(/^@import\s+["']tailwindcss["']\s*(?:;\s*)?$/gm, "");

  return result;
}

function findMatchingBrace(input: string, openIndex: number): number {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inComment = false;

  for (let i = openIndex; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inComment) {
      if (ch === "*" && next === "/") {
        inComment = false;
        i++;
      }
      continue;
    }

    if (!inSingle && !inDouble && ch === "/" && next === "*") {
      inComment = true;
      i++;
      continue;
    }

    if (!inDouble && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && ch === "\"") {
      inDouble = !inDouble;
      continue;
    }

    if (inSingle || inDouble)
      continue;

    if (ch === "{") {
      depth++;
    }
    else if (ch === "}") {
      depth--;
      if (depth === 0)
        return i;
    }
  }

  return -1;
}

type CssModuleResult = {
  scopedCss: string
  classMap: Record<string, string>
};

function processCssModules(css: string, filePath: string): CssModuleResult {
  const hash = shortHash(filePath);
  const classMap: Record<string, string> = {};

  // Replace class selectors with scoped versions
  const scopedCss = css.replace(/\.([a-z_][\w-]*)/gi, (_match, className: string) => {
    const scoped = `${className}_${hash}`;
    classMap[className] = scoped;
    return `.${scoped}`;
  });

  return { scopedCss, classMap };
}

// ---------------------------------------------------------------------------
// Transpile
// ---------------------------------------------------------------------------

function transpileModule(code: string, filePath: string): string {
  const hash = contentHash(code);
  const cached = transpiledModuleCache.get(filePath);
  if (cached && cached.hash === hash) {
    lastBuildCacheStats.transpileCacheHits++;
    return cached.code;
  }

  lastBuildCacheStats.transpileCacheMisses++;
  const result = transform(code, {
    transforms: ["typescript", "jsx", "imports"],
    jsxRuntime: "automatic",
    filePath,
  });
  transpiledModuleCache.set(filePath, { hash, code: result.code });
  return result.code;
}

// ---------------------------------------------------------------------------
// Module execution engine
// ---------------------------------------------------------------------------

function executeModules(
  entryPath: string,
  files: Map<string, WorkspaceFile>,
  externalModules: Record<string, Record<string, unknown>>,
): {
  entryExports: Record<string, unknown>
  moduleCache: Map<string, Record<string, unknown>>
} {
  const invalidated = computeInvalidatedModules(files);
  const moduleCache = new Map<string, Record<string, unknown>>();
  const dependencyTracker = new Map<string, string[]>();

  /**
   * Load a module by its already-resolved path.
   * Used both by localRequire (after resolution) and for replaying cached dependencies.
   */
  function loadResolved(resolved: string): Record<string, unknown> {
    // Already loaded this build (circular dep protection + dedup)
    if (moduleCache.has(resolved)) {
      return moduleCache.get(resolved)!;
    }

    const file = files.get(resolved);
    if (!file) {
      throw new Error(`File not found: "${resolved}"`);
    }

    // CSS file — delegate to shared helper
    if (resolved.endsWith(".css")) {
      const exports = loadCssModule(resolved, file);
      moduleCache.set(resolved, exports);
      return exports;
    }

    // Check execution cache for non-invalidated modules
    const cachedExec = executionCache.get(resolved);
    if (cachedExec && !invalidated.has(resolved)) {
      lastBuildCacheStats.executionCacheHits++;
      moduleCache.set(resolved, cachedExec.exports);
      // Restore dependency tracking from cache
      dependencyTracker.set(resolved, [...cachedExec.dependencies]);
      // Walk cached dependencies for side effects (CSS collection, cache population)
      for (const dep of cachedExec.dependencies) {
        if (!moduleCache.has(dep) && !externalModules[dep]) {
          loadResolved(dep);
        }
      }
      return cachedExec.exports;
    }

    lastBuildCacheStats.executionCacheMisses++;

    // JS/TS file — transpile and execute
    const moduleObj = { exports: {} as Record<string, unknown> };
    const exportsObj = moduleObj.exports;

    // Pre-populate cache for circular dependency protection
    moduleCache.set(resolved, exportsObj);

    const transpiledCode = transpileModule(file.content, resolved);

    const requireFn = (spec: string) => {
      // External module (bare specifier)
      if (externalModules[spec]) {
        return externalModules[spec];
      }

      const depResolved = resolveModulePath(spec, resolved, files, externalModules);
      if (!depResolved) {
        throw new Error(`Module not found: "${spec}" (imported from ${resolved})`);
      }
      if (externalModules[depResolved]) {
        return externalModules[depResolved];
      }

      // Track dependency (resolved path)
      const deps = dependencyTracker.get(resolved);
      if (deps) {
        deps.push(depResolved);
      }
      else {
        dependencyTracker.set(resolved, [depResolved]);
      }

      return loadResolved(depResolved);
    };

    // ⚠️ SECURITY: ユーザーが書いたワークスペースコードを `new Function` で同一オリジン
    // メインスレッドで実行している。前提として、ワークスペースコードは「同一ユーザー本人が
    // 書いたコード」であり外部入力ではない (LLM 出力もユーザー所有プロジェクト内に限定)。
    // それでも以下のリスクが残る:
    //   - localStorage / cookie / fetch を介した自オリジンへの操作
    //   - メモリ内の他コンポーネント state への到達
    // 将来的には `<iframe sandbox>` 内ワーカーで実行するべき (TODO)。
    // eslint-disable-next-line no-new-func -- ユーザー所有コードのバンドル実行用 (上記コメント参照)
    const factory = new Function(
      "require",
      "module",
      "exports",
      "__filename",
      transpiledCode,
    );

    factory(requireFn, moduleObj, exportsObj, resolved);

    // Update cache with final exports (module.exports may have been reassigned)
    moduleCache.set(resolved, moduleObj.exports);
    return moduleObj.exports;
  }

  function localRequire(specifier: string, importerPath: string): Record<string, unknown> {
    // External module
    if (externalModules[specifier]) {
      return externalModules[specifier];
    }

    const resolved = resolveModulePath(specifier, importerPath, files, externalModules);
    if (!resolved) {
      throw new Error(`Module not found: "${specifier}" (imported from ${importerPath})`);
    }

    // External module (resolved via path)
    if (externalModules[resolved]) {
      return externalModules[resolved];
    }

    return loadResolved(resolved);
  }

  const entryExports = localRequire(`./${entryPath}`, "");

  // Update execution cache with results from this build
  for (const [path, exports] of moduleCache) {
    if (!path.endsWith(".css")) {
      const file = files.get(path);
      if (file) {
        executionCache.set(path, {
          hash: contentHash(file.content),
          exports,
          dependencies: dependencyTracker.get(path) ?? [],
        });
      }
    }
  }

  return { entryExports, moduleCache };
}

function pickComponentFromExports(exports: Record<string, unknown>): React.ComponentType<Record<string, unknown>> | null {
  const candidate = (
    exports.MainComposition
    ?? exports.Composition
    ?? exports.default
  ) as unknown;
  return typeof candidate === "function"
    ? candidate as React.ComponentType<Record<string, unknown>>
    : null;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const ENTRY_POINT = "src/index.tsx";
const TAILWIND_CDN_URL = "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4";

const EMPTY_TAILWIND_CONFIG: TailwindConfig = {
  enabled: false,
  themeCSS: "",
  cdnUrl: TAILWIND_CDN_URL,
};

export function buildWorkspace(files: Map<string, WorkspaceFile>, options: BuildWorkspaceOptions = {}): BuildResult {
  const startedAt = Date.now();
  const projectId = options.projectId;
  currentBuildFiles = files;
  resetBuildCacheStats();
  pruneBuildCaches(files);
  // Check entry point exists
  if (!files.has(ENTRY_POINT)) {
    const errorMessage = `Entry point not found: ${ENTRY_POINT}`;
    logEditorEvent("warn", "editor.build.failed", {
      projectId,
      duration: Date.now() - startedAt,
      errorMessage,
    });
    return {
      Component: null,
      error: errorMessage,
      collectedStyles: [],
      tailwindConfig: EMPTY_TAILWIND_CONFIG,
    };
  }

  const externalModules = { ...STATIC_MODULES };

  // Build TailwindConfig based on package.json
  let tailwindConfig: TailwindConfig = EMPTY_TAILWIND_CONFIG;
  const twMajor = getTailwindMajorVersion(files);
  if (twMajor) {
    const themeBlocks: string[] = [];
    for (const [path, file] of files) {
      if (path.endsWith(".css")) {
        const theme = collectThemeBlocks(file.content);
        if (theme) {
          themeBlocks.push(theme);
        }
      }
    }
    tailwindConfig = {
      enabled: true,
      themeCSS: themeBlocks.join("\n"),
      cdnUrl: TAILWIND_CDN_URL,
    };
  }

  try {
    // Reset style collector for this build
    styleCollector = [];

    // Execute module graph starting from entry point
    const { entryExports, moduleCache } = executeModules(ENTRY_POINT, files, externalModules);

    // Capture collected styles
    const collectedStyles = [...styleCollector];
    styleCollector = [];

    // Prefer entry exports first; if index.tsx only calls registerRoot(), inspect loaded modules as fallback.
    let Component = pickComponentFromExports(entryExports);
    if (!Component) {
      for (const exports of moduleCache.values()) {
        Component = pickComponentFromExports(exports);
        if (Component)
          break;
      }
    }

    if (!Component) {
      const errorMessage = `No playable component export ("MainComposition" / "Composition" / default) found from ${ENTRY_POINT} module graph`;
      logEditorEvent("warn", "editor.build.failed", {
        projectId,
        duration: Date.now() - startedAt,
        errorMessage,
      });
      return {
        Component: null,
        error: errorMessage,
        collectedStyles,
        tailwindConfig,
      };
    }

    logEditorEvent("info", "editor.build.succeeded", {
      projectId,
      duration: Date.now() - startedAt,
      errorMessage: null,
      ...lastBuildCacheStats,
    });

    return {
      Component,
      error: null,
      collectedStyles,
      tailwindConfig,
    };
  }
  catch (err) {
    // Capture any styles collected before the error
    const collectedStyles = [...styleCollector];
    styleCollector = [];
    const errorMessage = err instanceof Error ? err.message : String(err);

    logEditorEvent("error", "editor.build.failed", {
      projectId,
      duration: Date.now() - startedAt,
      errorMessage,
      ...lastBuildCacheStats,
    });

    return {
      Component: null,
      error: errorMessage,
      collectedStyles,
      tailwindConfig,
    };
  }
}
