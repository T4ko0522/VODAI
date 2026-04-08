// ---------------------------------------------------------------------------
// CDN Module Loader — esm.sh から外部パッケージを動的ロード
// ---------------------------------------------------------------------------

import { logEditorEvent, toErrorMessage } from "../../../shared/utils/editor-logger";
import { ALLOWED_PACKAGE_MAP } from "./allowed-packages";

/** 組み込みモジュール（CDN フェッチ不要） */
const BUILTIN_PACKAGES = new Set([
  "react",
  "react-dom",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  "remotion",
  "@remotion/player",
  "@remotion/three",
  "@remotion/motion-blur",
  "@remotion/transitions",
  "@remotion/captions",
  "@remotion/media-utils",
  "@remotion/google-fonts",
  "typescript",
  "tailwindcss",
]);

/** npm パッケージ名として妥当かチェック（スコープ付きも許容） */
const VALID_PKG_NAME = /^(?:@[\da-z][\w.-]*\/)?[\da-z][\w.-]*$/i;

/** セッション内キャッシュ: "name@version" → モジュールエクスポート */
const moduleCache = new Map<string, Record<string, unknown>>();
const DEFAULT_MODULE_CACHE_LIMIT = 50;
let moduleCacheLimit = DEFAULT_MODULE_CACHE_LIMIT;

/** インストール済みモジュール（buildWorkspace から参照される） */
let installedModules: Record<string, Record<string, unknown>> = {};

function getCachedModule(cacheKey: string): Record<string, unknown> | null {
  const cached = moduleCache.get(cacheKey);
  if (!cached)
    return null;

  // LRU: access されたキーを末尾に移動
  moduleCache.delete(cacheKey);
  moduleCache.set(cacheKey, cached);
  return cached;
}

function setCachedModule(cacheKey: string, mod: Record<string, unknown>): void {
  if (moduleCache.has(cacheKey)) {
    moduleCache.delete(cacheKey);
  }
  moduleCache.set(cacheKey, mod);

  while (moduleCache.size > moduleCacheLimit) {
    const oldestKey = moduleCache.keys().next().value as string | undefined;
    if (!oldestKey)
      break;
    moduleCache.delete(oldestKey);
  }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CdnLoadResult = {
  modules: Record<string, Record<string, unknown>>
  fetchErrors: Array<{ name: string, version: string, error: string }>
};

type ModuleImporter = (url: string) => Promise<Record<string, unknown>>;

const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 300;

type CdnProvider = {
  name: "esm.sh" | "jsdelivr" | "unpkg"
  buildUrl: (name: string, version: string) => string
};

const CDN_PROVIDERS: CdnProvider[] = [
  {
    name: "esm.sh",
    buildUrl: (name, version) => `https://esm.sh/${name}@${version}`,
  },
  {
    name: "jsdelivr",
    buildUrl: (name, version) => `https://cdn.jsdelivr.net/npm/${name}@${version}/+esm`,
  },
  {
    name: "unpkg",
    buildUrl: (name, version) => `https://unpkg.com/${name}@${version}?module`,
  },
];

const defaultModuleImporter: ModuleImporter = async (url) => {
  return await import(/* webpackIgnore: true */ url) as Record<string, unknown>;
};

let moduleImporter: ModuleImporter = defaultModuleImporter;

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

let sleepForRetry: (ms: number) => Promise<void> = sleep;

function isTransientImportError(message: string): boolean {
  const normalized = message.toLowerCase();

  // 404 / not found 系は恒久失敗として扱う（リトライしない）
  if (
    normalized.includes(" 404")
    || normalized.includes("status 404")
    || normalized.includes("not found")
    || normalized.includes("cannot find package")
  ) {
    return false;
  }

  // ネットワークや一時的失敗のみリトライ対象
  return (
    normalized.includes("failed to fetch")
    || normalized.includes("fetch failed")
    || normalized.includes("network")
    || normalized.includes("timed out")
    || normalized.includes("timeout")
    || normalized.includes("econnreset")
    || normalized.includes("eai_again")
    || normalized.includes("enotfound")
  );
}

async function importWithRetry(url: string): Promise<Record<string, unknown>> {
  let attempt = 0;
  let lastError: unknown = null;

  while (attempt <= MAX_RETRIES) {
    try {
      return await moduleImporter(url);
    }
    catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const canRetry = isTransientImportError(message);
      if (!canRetry || attempt === MAX_RETRIES) {
        throw error;
      }
      const delay = RETRY_BASE_DELAY_MS * (2 ** attempt);
      await sleepForRetry(delay);
    }
    attempt += 1;
  }

  throw lastError;
}

async function importWithFallback(name: string, version: string): Promise<{
  mod: Record<string, unknown>
  provider: CdnProvider["name"]
}> {
  const errors: string[] = [];

  for (const provider of CDN_PROVIDERS) {
    const url = provider.buildUrl(name, version);
    try {
      const mod = await importWithRetry(url);
      return { mod, provider: provider.name };
    }
    catch (error) {
      const message = toErrorMessage(error);
      errors.push(`${provider.name}: ${message}`);
    }
  }

  throw new Error(errors.join(" | "));
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * package.json の content 文字列から dependencies を抽出する。
 * パース失敗時は空オブジェクトを返す。
 */
function parseDependencies(content: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(content);
    if (
      typeof parsed !== "object"
      || parsed === null
      || !("dependencies" in parsed)
    ) {
      return {};
    }
    const deps = (parsed as Record<string, unknown>).dependencies;
    if (typeof deps !== "object" || deps === null) {
      return {};
    }
    return deps as Record<string, string>;
  }
  catch {
    return {};
  }
}

/**
 * 組み込み以外の dependencies を esm.sh から並列フェッチする。
 * 個別の失敗は他に影響させない（Promise.allSettled）。
 */
async function prefetchCdnModules(
  deps: Record<string, string>,
  projectId: string | null | undefined,
): Promise<CdnLoadResult> {
  const modules: Record<string, Record<string, unknown>> = {};
  const fetchErrors: CdnLoadResult["fetchErrors"] = [];

  const entries = Object.entries(deps).filter(
    ([name]) =>
      !BUILTIN_PACKAGES.has(name)
      && VALID_PKG_NAME.test(name)
      && ALLOWED_PACKAGE_MAP.has(name),
  );

  if (entries.length === 0) {
    return { modules, fetchErrors };
  }

  const tasks = entries.map(async ([name, version]) => {
    // 範囲記号 (^ ~ > >= < <=) + 空白 + "v" prefix を除去。
    // 旧実装は先頭の連続記号のみ削っていたため "^>=1.0" や " ^1.0" 等を取りこぼしていた。
    const cleanVersion = version.trim().replace(/^[\s^~><=v]+/i, "");
    const cacheKey = `${name}@${cleanVersion}`;
    const startedAt = Date.now();

    // キャッシュヒット
    const cached = getCachedModule(cacheKey);
    if (cached) {
      logEditorEvent("info", "editor.cdn.fetch", {
        projectId,
        packageName: name,
        version: cleanVersion,
        duration: Date.now() - startedAt,
        cacheHit: true,
        cdnProvider: "cache",
        error: null,
      });
      return { name, mod: cached, error: null };
    }

    try {
      const { mod, provider } = await importWithFallback(name, cleanVersion);
      setCachedModule(cacheKey, mod);
      logEditorEvent("info", "editor.cdn.fetch", {
        projectId,
        packageName: name,
        version: cleanVersion,
        duration: Date.now() - startedAt,
        cacheHit: false,
        cdnProvider: provider,
        error: null,
      });
      return { name, mod, error: null };
    }
    catch (err) {
      const message = toErrorMessage(err);
      logEditorEvent("warn", "editor.cdn.fetch", {
        projectId,
        packageName: name,
        version: cleanVersion,
        duration: Date.now() - startedAt,
        cacheHit: false,
        cdnProvider: "all-failed",
        error: message,
      });
      return { name, mod: null, error: message, version: cleanVersion };
    }
  });

  const results = await Promise.allSettled(tasks);

  for (const result of results) {
    if (result.status === "fulfilled") {
      const { name, mod, error } = result.value;
      if (mod) {
        modules[name] = mod;
      }
      else if (error) {
        const version = (result.value as { version?: string }).version ?? "";
        fetchErrors.push({ name, version, error });
      }
    }
  }

  return { modules, fetchErrors };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * package.json の内容をパースし、CDN から依存パッケージをインストールする。
 * 結果は内部キャッシュに保持され、buildWorkspace から参照される。
 */
export async function installDependencies(
  packageJsonContent: string,
  options?: { projectId?: string | null },
): Promise<CdnLoadResult> {
  const deps = parseDependencies(packageJsonContent);
  const result = await prefetchCdnModules(deps, options?.projectId);
  installedModules = { ...result.modules };
  return result;
}

/**
 * インストール済みの CDN モジュールを取得する。
 * buildWorkspace から同期的に呼び出される。
 */
export function getInstalledModules(): Record<string, Record<string, unknown>> {
  return installedModules;
}

export function __setModuleImporterForTests(importer: ModuleImporter | null): void {
  moduleImporter = importer ?? defaultModuleImporter;
}

export function __setRetrySleepForTests(fn: ((ms: number) => Promise<void>) | null): void {
  sleepForRetry = fn ?? sleep;
}

export function __resetCdnModuleLoaderForTests(): void {
  moduleImporter = defaultModuleImporter;
  sleepForRetry = sleep;
  moduleCache.clear();
  moduleCacheLimit = DEFAULT_MODULE_CACHE_LIMIT;
  installedModules = {};
}

export function __setModuleCacheLimitForTests(limit: number): void {
  moduleCacheLimit = Math.max(1, Math.floor(limit));
}

export function __getModuleCacheKeysForTests(): string[] {
  return [...moduleCache.keys()];
}
