import type { DependencyList } from "react";

import { nullish } from "@libts/nullish";
import { useMemo } from "react";

/**
 * 2 つの URL pathname を `/` で連結する。
 *
 * `node:path` の `join` は Windows でセパレータが `\` になり、URL として
 * 不正になるため使えない（`useURL` は browser でも実行されうる hook）。
 */
function joinUrlPath(base: string, path: string): string {
  if (!base || base === "/") {
    return path.startsWith("/") ? path : `/${path}`;
  }
  const left = base.replace(/\/+$/, "");
  const right = path.replace(/^\/+/, "");
  return `${left}/${right}`;
}

/**
 * Generate a memoized URL object based on the path and optional dependencies.
 *
 * @example
 * ```jsx
 * const { data, isLoading } = useSWR(
 *   useURL('/api/v1/data', [token]),
 *   useFetcher('GET', getAuthorization(token)),
 * );
 * ```
 */
export function useURL(path: string): URL;
export function useURL(path: string, deps: DependencyList): URL | null;
export function useURL(path: string, deps?: DependencyList) {
  return useMemo(() => {
    if (deps && deps.map(nullish).includes(null))
      return null;
    const baseURL = new URL(String(process.env.NEXT_PUBLIC_API_URL));
    return new URL(joinUrlPath(baseURL.pathname, path), baseURL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...(deps ?? [])]);
}
