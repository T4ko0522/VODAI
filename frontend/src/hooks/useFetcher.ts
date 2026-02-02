import merge from "deepmerge";

import { useMemo } from "react";

export const fetcher: <T>(
  input: URL | RequestInfo,
  init?: RequestInit,
) => Promise<T> = async (...args) => {
  const input: (typeof args)[0] = args[0];
  const init: (typeof args)[1] = { ...args[1] };
  const res = await fetch(input, init);
  if (!res.ok)
    throw await res.json();
  return await res.json();
};

export const useFetcher = <Q, S>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  init?: RequestInit,
) => {
  return useMemo(() => {
    switch (method) {
      case "GET":
        return (url: URL) => fetcher<S>(url, merge({ method }, init ?? {}));

      case "POST":
        return (url: URL, { arg }: { arg: Q }) =>
          fetcher<S>(
            url,
            merge(
              {
                method,
                body: JSON.stringify(arg),
                headers: { "Content-Type": "application/json" },
              },
              init ?? {},
            ),
          );

      case "PUT":
        return (url: URL, { arg }: { arg: Q }) =>
          fetcher<S>(
            url,
            merge(
              {
                method,
                body: JSON.stringify(arg),
                headers: { "Content-Type": "application/json" },
              },
              init ?? {},
            ),
          );

      case "PATCH":
        return (url: URL, { arg }: { arg: Q }) =>
          fetcher<S>(
            url,
            merge(
              {
                method,
                body: JSON.stringify(arg),
                headers: { "Content-Type": "application/json" },
              },
              init ?? {},
            ),
          );

      case "DELETE":
        return (url: URL, { arg }: { arg?: Q } = {}) =>
          fetcher<S>(
            url,
            merge(
              {
                method,
                ...(arg !== undefined && {
                  body: JSON.stringify(arg),
                  headers: { "Content-Type": "application/json" },
                }),
              },
              init ?? {},
            ),
          );

      default:
        throw new Error(`Unsupported method: ${method}`);
    }
  }, [method, init]);
};
