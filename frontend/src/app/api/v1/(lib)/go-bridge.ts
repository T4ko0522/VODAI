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
    /** 追加ヘッダ（例: SSE 用 Accept: text/event-stream） */
    headers?: Record<string, string>
    /**
     * 外部から渡される AbortSignal。
     * 指定された場合は timeoutMs を無視し、このシグナルだけで abort を制御する。
     * SSE のような長期接続では `request.signal` を渡すことでクライアント切断時に
     * 上流も切断する。
     */
    signal?: AbortSignal
  },
): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${GO_SERVICE_TOKEN}`,
    ...options.headers,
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
    signal: options.signal ?? AbortSignal.timeout(options.timeoutMs ?? 30_000),
  });
}
