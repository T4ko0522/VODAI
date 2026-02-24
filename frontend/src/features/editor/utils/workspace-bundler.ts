import type { WorkspaceFile } from "../stores/workspace-store";

import * as RemotionPlayer from "@remotion/player";
import * as React from "react";
import * as jsxDevRuntime from "react/jsx-dev-runtime";
import * as jsxRuntime from "react/jsx-runtime";
import * as Remotion from "remotion";
import { transform } from "sucrase";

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

const EXTERNAL_MODULES: Record<string, Record<string, unknown>> = {
  "react": React as unknown as Record<string, unknown>,
  "react/jsx-runtime": jsxRuntime as unknown as Record<string, unknown>,
  "react/jsx-dev-runtime": jsxDevRuntime as unknown as Record<string, unknown>,
  "remotion": Remotion as unknown as Record<string, unknown>,
  "@remotion/player": RemotionPlayer as unknown as Record<string, unknown>,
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
): string | null {
  // Bare specifier → external modules
  if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
    return EXTERNAL_MODULES[specifier] ? specifier : null;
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
): Record<string, unknown> {
  const moduleCache = new Map<string, Record<string, unknown>>();

  function localRequire(specifier: string, importerPath: string): Record<string, unknown> {
    // External module
    if (EXTERNAL_MODULES[specifier]) {
      return EXTERNAL_MODULES[specifier];
    }

    const resolved = resolveModulePath(specifier, importerPath, files);
    if (!resolved) {
      throw new Error(`Module not found: "${specifier}" (imported from ${importerPath})`);
    }

    // External module (resolved via path)
    if (EXTERNAL_MODULES[resolved]) {
      return EXTERNAL_MODULES[resolved];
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

  try {
    // Clean up previous styles
    cleanupStyles();

    // Execute module graph starting from entry point
    const exports = executeModules(ENTRY_POINT, files);

    // Find the component: named export "Composition" or default export
    const Component = (
      (exports as Record<string, unknown>).Composition
      ?? (exports as Record<string, unknown>).default
    ) as React.ComponentType<Record<string, unknown>> | undefined;

    if (!Component || typeof Component !== "function") {
      return {
        Component: null,
        error: `No "Composition" or default export found in ${ENTRY_POINT}`,
        cleanup: cleanupStyles,
      };
    }

    return {
      Component,
      error: null,
      cleanup: cleanupStyles,
    };
  }
  catch (err) {
    return {
      Component: null,
      error: err instanceof Error ? err.message : String(err),
      cleanup: cleanupStyles,
    };
  }
}
