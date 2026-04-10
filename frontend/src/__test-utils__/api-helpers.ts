import type { NextRequest } from "next/server";

type MakeReqOptions = {
  auth?: string | null
  body?: unknown
  requestId?: string
};

/**
 * API ルートテスト用の NextRequest モック。
 * - `auth`: `"Bearer token"` or `null` (デフォルト: `"Bearer valid-token"`)
 * - `body`: POST/PATCH ボディ（指定すると `request.json()` が返す）
 * - `requestId`: `x-request-id` ヘッダー値
 */
export function makeReq(options: MakeReqOptions = {}): NextRequest {
  const { auth = "Bearer valid-token", body, requestId = "req-test" } = options;
  return {
    headers: {
      get: (name: string) => {
        if (name.toLowerCase() === "authorization")
          return auth;
        if (name.toLowerCase() === "x-request-id")
          return requestId;
        return null;
      },
    },
    cookies: { get: () => undefined },
    ...(body !== undefined && {
      json: () => Promise.resolve(body),
    }),
  } as unknown as NextRequest;
}

/**
 * Next.js App Router の動的パラメータモック。
 * `{ params: Promise.resolve({ [key]: value }) }` を返す。
 */
export function makeParams<K extends string>(
  key: K,
  value: string,
): { params: Promise<Record<K, string>> } {
  return { params: Promise.resolve({ [key]: value } as Record<K, string>) };
}
