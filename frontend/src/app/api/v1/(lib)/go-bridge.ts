/**
 * Go Backend への fetch ヘルパー (analyze / export / jobs などの API Routes 共通)
 *
 * - URL ビルドと service token 注入をここに集約し、route.ts から直 fetch を排除する
 * - userId 指定時は Go backend 側の所有者チェック用に信頼済み proxy header を付与する
 * - body 省略時は Content-Type を付けず、GET/DELETE などのメソッドにそのまま使える
 */

import "server-only";

const GO_BACKEND_URL = process.env.GO_BACKEND_URL ?? "http://localhost:8081";
const GO_SERVICE_TOKEN = process.env.GO_SERVICE_TOKEN;

export async function goFetch(
  path: string,
  options: {
    method: string
    body?: unknown
    timeoutMs?: number
    userId?: string
  },
): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${GO_SERVICE_TOKEN}`,
  };

  if (options.userId) {
    headers["X-Vodai-User-Id"] = options.userId;
  }

  let bodyStr: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    bodyStr = JSON.stringify(options.body);
  }

  return fetch(`${GO_BACKEND_URL}${path}`, {
    method: options.method,
    headers,
    body: bodyStr,
    signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
  });
}
