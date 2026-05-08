import { useSyncExternalStore } from "react";

/**
 * SSR / 初回 hydrate と CSR で結果が異なる UI を扱うためのマウント検知。
 *
 * `useSyncExternalStore` のサブスクリプションを no-op にすることで、
 * サーバーでは ``false``、クライアントでは ``true`` を返す純粋なフックとして
 * 振る舞う。`useEffect + setState` パターンと違って 1 回の余計な
 * 再レンダリングが発生しないため、各所で使うときに揃えやすい。
 */
export function useMounted(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}
