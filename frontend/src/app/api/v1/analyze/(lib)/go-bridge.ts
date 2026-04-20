/**
 * Go Backend への fetch ヘルパー（analyze 用）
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
  },
): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${GO_SERVICE_TOKEN}`,
  };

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
