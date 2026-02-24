import type { WorkspaceFile } from "../stores/workspace-store";

import * as RemotionCaptions from "@remotion/captions";
import * as RemotionGoogleFonts from "@remotion/google-fonts";
import * as RemotionMediaUtils from "@remotion/media-utils";
import * as RemotionMotionBlur from "@remotion/motion-blur";
import * as RemotionPlayer from "@remotion/player";
import * as RemotionThree from "@remotion/three";
import * as RemotionTransitions from "@remotion/transitions";
import * as React from "react";
import * as jsxDevRuntime from "react/jsx-dev-runtime";
import * as jsxRuntime from "react/jsx-runtime";
import * as Remotion from "remotion";
import { transform } from "sucrase";

import { getInstalledModules } from "./cdn-module-loader";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type BuildResult = {
  Component: React.ComponentType<Record<string, unknown>> | null
  error: string | null
  cleanup: () => void
};

// ---------------------------------------------------------------------------
// External module registry
// ---------------------------------------------------------------------------

const STATIC_MODULES: Record<string, Record<string, unknown>> = {
  "react": React as unknown as Record<string, unknown>,
  "react/jsx-runtime": jsxRuntime as unknown as Record<string, unknown>,
  "react/jsx-dev-runtime": jsxDevRuntime as unknown as Record<string, unknown>,
  "remotion": Remotion as unknown as Record<string, unknown>,
  "@remotion/player": RemotionPlayer as unknown as Record<string, unknown>,
  "@remotion/three": RemotionThree as unknown as Record<string, unknown>,
  "@remotion/motion-blur": RemotionMotionBlur as unknown as Record<string, unknown>,
  "@remotion/transitions": RemotionTransitions as unknown as Record<string, unknown>,
  "@remotion/captions": RemotionCaptions as unknown as Record<string, unknown>,
  "@remotion/media-utils": RemotionMediaUtils as unknown as Record<string, unknown>,
  "@remotion/google-fonts": RemotionGoogleFonts as unknown as Record<string, unknown>,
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

const STYLE_TAG_ATTR = "data-vodai-ws";
const TAILWIND_SCRIPT_ID = "vodai-tailwind-cdn";
const TAILWIND_CDN_URLS: Record<number, string> = {
  3: "https://cdn.tailwindcss.com",
  4: "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4",
};

function shortHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36).slice(0, 6);
}

function cleanupStyles(): void {
  if (typeof document === "undefined")
    return;
  const tags = document.querySelectorAll(`style[${STYLE_TAG_ATTR}]`);
  tags.forEach(tag => tag.remove());
}

function cleanupTailwindCdn(): void {
  if (typeof document === "undefined")
    return;
  const script = document.getElementById(TAILWIND_SCRIPT_ID);
  if (script)
    script.remove();
  // Tailwind CDN が生成する style タグもクリーンアップ
  const twStyles = document.querySelectorAll("style[data-tailwind]");
  twStyles.forEach(tag => tag.remove());
}

function ensureTailwindCdn(majorVersion: number): void {
  if (typeof document === "undefined")
    return;
  const cdnUrl = TAILWIND_CDN_URLS[majorVersion] ?? TAILWIND_CDN_URLS[4];
  const existing = document.getElementById(TAILWIND_SCRIPT_ID) as HTMLScriptElement | null;
  // 既に同じ URL のスクリプトがあればスキップ
  if (existing && existing.src === cdnUrl)
    return;
  // バージョンが変わった場合は差し替え
  if (existing)
    existing.remove();
  const script = document.createElement("script");
  script.id = TAILWIND_SCRIPT_ID;
  script.src = cdnUrl;
  document.head.appendChild(script);
}

function injectStyle(path: string, css: string): void {
  if (typeof document === "undefined")
    return;
  const style = document.createElement("style");
  style.setAttribute(STYLE_TAG_ATTR, path);
  style.textContent = css;
  document.head.appendChild(style);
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
  const result = transform(code, {
    transforms: ["typescript", "jsx", "imports"],
    jsxRuntime: "automatic",
    filePath,
  });
  return result.code;
}

// ---------------------------------------------------------------------------
// Module execution engine
// ---------------------------------------------------------------------------

function executeModules(
  entryPath: string,
  files: Map<string, WorkspaceFile>,
  externalModules: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  const moduleCache = new Map<string, Record<string, unknown>>();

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

    // Check cache
    if (moduleCache.has(resolved)) {
      return moduleCache.get(resolved)!;
    }

    const file = files.get(resolved);
    if (!file) {
      throw new Error(`File not found: "${resolved}" (imported from ${importerPath})`);
    }

    // CSS file
    if (resolved.endsWith(".css")) {
      let exports: Record<string, unknown>;
      if (resolved.includes(".module.")) {
        const { scopedCss, classMap } = processCssModules(file.content, resolved);
        injectStyle(resolved, scopedCss);
        exports = { default: classMap, __esModule: true };
      }
      else {
        injectStyle(resolved, file.content);
        exports = { default: {}, __esModule: true };
      }
      moduleCache.set(resolved, exports);
      return exports;
    }

    // JS/TS file — transpile and execute
    const moduleObj = { exports: {} as Record<string, unknown> };
    const exportsObj = moduleObj.exports;

    // Pre-populate cache for circular dependency protection
    moduleCache.set(resolved, exportsObj);

    const transpiledCode = transpileModule(file.content, resolved);

    const requireFn = (spec: string) => localRequire(spec, resolved);

    // eslint-disable-next-line no-new-func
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

  return localRequire(`./${entryPath}`, "");
}

// ---------------------------------------------------------------------------
// Tailwind version detection
// ---------------------------------------------------------------------------

/** package.json の tailwindcss バージョンからメジャーバージョンを返す (null = 未使用) */
function getTailwindMajorVersion(files: Map<string, WorkspaceFile>): number | null {
  const pkg = files.get("package.json");
  if (!pkg)
    return null;
  try {
    const parsed = JSON.parse(pkg.content) as Record<string, unknown>;
    const deps = parsed.dependencies as Record<string, string> | undefined;
    if (!deps || !deps.tailwindcss)
      return null;
    const clean = deps.tailwindcss.replace(/[\^~>=<\s]/g, "");
    const major = Number.parseInt(clean.split(".")[0], 10);
    return Number.isNaN(major) ? null : major;
  }
  catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const ENTRY_POINT = "src/Composition.tsx";

export function buildWorkspace(files: Map<string, WorkspaceFile>): BuildResult {
  const noop = () => {};

  // Check entry point exists
  if (!files.has(ENTRY_POINT)) {
    return {
      Component: null,
      error: `Entry point not found: ${ENTRY_POINT}`,
      cleanup: noop,
    };
  }

  const twMajor = getTailwindMajorVersion(files);
  const cleanup = () => {
    cleanupStyles();
    cleanupTailwindCdn();
  };

  const externalModules = { ...STATIC_MODULES, ...getInstalledModules() };

  try {
    // Clean up previous styles
    cleanupStyles();

    // Tailwind: バージョンに応じた CDN スクリプトを注入
    if (twMajor !== null) {
      ensureTailwindCdn(twMajor);
    }
    else {
      cleanupTailwindCdn();
    }

    // Execute module graph starting from entry point
    const exports = executeModules(ENTRY_POINT, files, externalModules);

    // Find the component: named export "Composition" or default export
    const Component = (
      (exports as Record<string, unknown>).Composition
      ?? (exports as Record<string, unknown>).default
    ) as React.ComponentType<Record<string, unknown>> | undefined;

    if (!Component || typeof Component !== "function") {
      return {
        Component: null,
        error: `No "Composition" or default export found in ${ENTRY_POINT}`,
        cleanup,
      };
    }

    return {
      Component,
      error: null,
      cleanup,
    };
  }
  catch (err) {
    return {
      Component: null,
      error: err instanceof Error ? err.message : String(err),
      cleanup,
    };
  }
}
