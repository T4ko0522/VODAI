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
const PREVIEW_SCOPE_SELECTOR = "[data-vodai-preview-root=\"workspace\"]";

function shortHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(36).slice(0, 6);
}

const TAILWIND_MANAGED_VALUES = new Set(["tailwind", "tailwind-input"]);

function cleanupStyles(): void {
  if (typeof document === "undefined")
    return;
  const tags = document.querySelectorAll(`style[${STYLE_TAG_ATTR}]`);
  tags.forEach((tag) => {
    const attrValue = tag.getAttribute(STYLE_TAG_ATTR);
    if (attrValue && TAILWIND_MANAGED_VALUES.has(attrValue))
      return;
    tag.remove();
  });
}

// ---------------------------------------------------------------------------
// Tailwind Browser (@tailwindcss/browser) integration
// ---------------------------------------------------------------------------

let twCleanup: (() => void) | null = null;
let twActiveVersion: number | null = null;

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
  let match: RegExpExecArray | null;

  while ((match = re.exec(css)) !== null) {
    const openIndex = match.index + match[0].length - 1; // index of '{'
    const closeIndex = findMatchingBrace(css, openIndex);
    if (closeIndex === -1)
      continue;
    blocks.push(css.slice(match.index, closeIndex + 1));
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
  let match: RegExpExecArray | null;

  // Process from end to start to keep indices stable
  const ranges: Array<{ start: number, end: number, innerContent: string }> = [];
  while ((match = re.exec(result)) !== null) {
    const openIndex = match.index + match[0].length - 1;
    const closeIndex = findMatchingBrace(result, openIndex);
    if (closeIndex === -1)
      continue;
    const innerContent = result.slice(openIndex + 1, closeIndex);
    ranges.push({ start: match.index, end: closeIndex + 1, innerContent });
  }

  for (let i = ranges.length - 1; i >= 0; i--) {
    result = `${result.slice(0, ranges[i].start)}:root {${ranges[i].innerContent}}${result.slice(ranges[i].end)}`;
  }

  // Remove @import "tailwindcss" lines
  result = result.replace(/^@import\s+["']tailwindcss["']\s*(?:;\s*)?$/gm, "");

  return result;
}

function setupTailwindBrowser(themeCSS: string): void {
  if (typeof document === "undefined")
    return;

  // Idempotent: already active — just update the input style content
  if (twActiveVersion !== null && twCleanup) {
    const existing = document.head.querySelector(`style[${STYLE_TAG_ATTR}="tailwind-input"]`);
    if (existing) {
      existing.textContent = `@import "tailwindcss";\n${themeCSS}`;
    }
    return;
  }

  // Clean up old setup if any
  if (twCleanup) {
    cleanupTailwindBrowser();
  }

  // 1. Create scoped output <style>
  const scopedStyle = document.createElement("style");
  scopedStyle.setAttribute(STYLE_TAG_ATTR, "tailwind");
  document.head.appendChild(scopedStyle);

  // 2. Create input <style type="text/tailwindcss"> with @import + @theme
  const inputStyle = document.createElement("style");
  inputStyle.setAttribute("type", "text/tailwindcss");
  inputStyle.setAttribute(STYLE_TAG_ATTR, "tailwind-input");
  inputStyle.textContent = `@import "tailwindcss";\n${themeCSS}`;
  document.head.appendChild(inputStyle);

  // 3. Inject @tailwindcss/browser CDN script
  const script = document.createElement("script");
  script.setAttribute(STYLE_TAG_ATTR, "tailwind-script");
  script.src = "https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4";
  script.type = "module";
  document.head.appendChild(script);

  // 4. Set up MutationObserver to intercept Tailwind output
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (
          node instanceof HTMLStyleElement
          && !node.hasAttribute(STYLE_TAG_ATTR)
          && node.sheet
        ) {
          const content = node.textContent ?? "";
          // Detect Tailwind output
          if (content.includes("--tw-") || content.includes("@layer") || content.includes("*,::before,::after")) {
            // Hide original output
            node.media = "not all";
            // Scope and apply
            scopedStyle.textContent = scopeGlobalCss(content);
          }
        }
      }

      // Also handle characterData changes
      if (
        mutation.type === "characterData"
        && mutation.target.parentElement instanceof HTMLStyleElement
      ) {
        const styleEl = mutation.target.parentElement;
        if (
          !styleEl.hasAttribute(STYLE_TAG_ATTR)
          && (styleEl.textContent?.includes("--tw-") || styleEl.textContent?.includes("@layer") || styleEl.textContent?.includes("*,::before,::after"))
        ) {
          styleEl.media = "not all";
          scopedStyle.textContent = scopeGlobalCss(styleEl.textContent ?? "");
        }
      }
    }
  });

  observer.observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });

  // Store cleanup function
  twActiveVersion = 4;
  twCleanup = () => {
    observer.disconnect();
    scopedStyle.remove();
    inputStyle.remove();
    script.remove();
    // Remove any Tailwind output style tags that were hidden
    document.querySelectorAll("style[media=\"not all\"]").forEach((el) => {
      if (
        !el.hasAttribute(STYLE_TAG_ATTR)
        && (el.textContent?.includes("--tw-") || el.textContent?.includes("@layer") || el.textContent?.includes("*,::before,::after"))
      ) {
        el.remove();
      }
    });
    twActiveVersion = null;
    twCleanup = null;
  };
}

function cleanupTailwindBrowser(): void {
  if (twCleanup) {
    twCleanup();
  }
}

function injectStyle(path: string, css: string): void {
  if (typeof document === "undefined")
    return;
  const style = document.createElement("style");
  style.setAttribute(STYLE_TAG_ATTR, path);
  style.textContent = css;
  document.head.appendChild(style);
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

function findNextTopLevelToken(input: string, start: number): { index: number, token: string } | null {
  let inSingle = false;
  let inDouble = false;
  let inComment = false;
  let parenDepth = 0;

  for (let i = start; i < input.length; i++) {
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

    if (ch === "(") {
      parenDepth++;
      continue;
    }
    if (ch === ")" && parenDepth > 0) {
      parenDepth--;
      continue;
    }
    if (parenDepth > 0)
      continue;

    if (ch === "{" || ch === ";" || ch === "}") {
      return { index: i, token: ch };
    }
  }

  return null;
}

function scopeSelector(selector: string): string {
  const trimmed = selector.trim();
  if (!trimmed)
    return trimmed;

  if (/^(?::root|:host|html|body|#root)\b/.test(trimmed)) {
    return trimmed.replace(/^(:root|:host|html|body|#root)\b/, PREVIEW_SCOPE_SELECTOR);
  }

  if (trimmed.startsWith(PREVIEW_SCOPE_SELECTOR))
    return trimmed;

  return `${PREVIEW_SCOPE_SELECTOR} ${trimmed}`;
}

function scopeSelectors(selectorText: string): string {
  return selectorText
    .split(",")
    .map(scopeSelector)
    .join(", ");
}

export function scopeGlobalCss(css: string): string {
  let out = "";
  let i = 0;

  while (i < css.length) {
    const nextToken = findNextTopLevelToken(css, i);
    if (!nextToken) {
      out += css.slice(i);
      break;
    }

    if (nextToken.token === ";") {
      out += css.slice(i, nextToken.index + 1);
      i = nextToken.index + 1;
      continue;
    }

    if (nextToken.token === "}") {
      out += "}";
      i = nextToken.index + 1;
      continue;
    }

    const open = nextToken.index;
    const prelude = css.slice(i, open);
    const close = findMatchingBrace(css, open);
    if (close === -1) {
      out += css.slice(i);
      break;
    }
    const block = css.slice(open + 1, close);
    const trimmedPrelude = prelude.trimStart();

    if (
      trimmedPrelude.startsWith("@media")
      || trimmedPrelude.startsWith("@supports")
      || trimmedPrelude.startsWith("@container")
      || trimmedPrelude.startsWith("@layer")
    ) {
      out += `${prelude}{${scopeGlobalCss(block)}}`;
    }
    else if (trimmedPrelude.startsWith("@")) {
      out += `${prelude}{${block}}`;
    }
    else {
      out += `${scopeSelectors(prelude)}{${block}}`;
    }

    i = close + 1;
  }

  return out;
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
      // Strip @theme / @import "tailwindcss" — handled by Play CDN
      const strippedCss = stripTailwindDirectives(file.content);
      let exports: Record<string, unknown>;
      if (resolved.includes(".module.")) {
        const { scopedCss, classMap } = processCssModules(strippedCss, resolved);
        injectStyle(resolved, scopeGlobalCss(scopedCss));
        exports = { default: classMap, __esModule: true };
      }
      else {
        injectStyle(resolved, scopeGlobalCss(strippedCss));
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

  const cleanup = () => {
    cleanupStyles();
    cleanupTailwindBrowser();
  };

  const externalModules = { ...STATIC_MODULES, ...getInstalledModules() };

  // Set up or clean up Tailwind CDN based on package.json
  const twMajor = getTailwindMajorVersion(files);
  if (twMajor) {
    // Collect @theme blocks from all CSS files
    const themeBlocks: string[] = [];
    for (const [path, file] of files) {
      if (path.endsWith(".css")) {
        const theme = collectThemeBlocks(file.content);
        if (theme) {
          themeBlocks.push(theme);
        }
      }
    }
    setupTailwindBrowser(themeBlocks.join("\n"));
  }
  else {
    cleanupTailwindBrowser();
  }

  try {
    // Clean up previous styles
    cleanupStyles();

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
