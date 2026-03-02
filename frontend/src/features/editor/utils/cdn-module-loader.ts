// ---------------------------------------------------------------------------
// CDN Module Loader — esm.sh から外部パッケージを動的ロード
// ---------------------------------------------------------------------------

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

/** インストール済みモジュール（buildWorkspace から参照される） */
let installedModules: Record<string, Record<string, unknown>> = {};

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CdnLoadResult = {
  modules: Record<string, Record<string, unknown>>
  fetchErrors: Array<{ name: string, version: string, error: string }>
};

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
    const cleanVersion = version.replace(/^[\^~>=<]*/, "");
    const cacheKey = `${name}@${cleanVersion}`;

    // キャッシュヒット
    const cached = moduleCache.get(cacheKey);
    if (cached) {
      return { name, mod: cached, error: null };
    }

    try {
      const url = `https://esm.sh/${name}@${cleanVersion}`;
      const mod = await import(/* webpackIgnore: true */ url) as Record<string, unknown>;
      moduleCache.set(cacheKey, mod);
      return { name, mod, error: null };
    }
    catch (err) {
      const message = err instanceof Error ? err.message : String(err);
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
): Promise<CdnLoadResult> {
  const deps = parseDependencies(packageJsonContent);
  const result = await prefetchCdnModules(deps);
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
