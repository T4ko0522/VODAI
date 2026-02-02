import type { DependencyList } from "react";
import { join } from "node:path";

import { nullish } from "@libts/nullish";
import { useMemo } from "react";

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
    return new URL(join(baseURL.pathname, path), baseURL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...(deps ?? [])]);
}
