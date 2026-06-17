import { logger } from "./apiLogger";
import { goFetch } from "./go-bridge";
import "server-only";

/**
 * レート制限。判定は Go backend の `/internal/rate-limit/check`
 * (Redis sliding-window) に委譲する。
 *
 * 認証エンドポイントは Next.js ネイティブ (Supabase Auth) だが、レート制限の
 * 状態はプロセス間で共有する必要があるため Go 側に集約する
 * (.claude/rules/nextjs_backend.md: レート制限は Go 側で制御)。
 * backend / Redis 障害時は **fail-open** (可用性優先: 認証フローを巻き込んで
 * 全ユーザーをロックアウトしない)。fail-open は warn ログで観測する。
 */

export type RateLimitResult = {
  success: boolean
  remaining: number
  resetMs: number
};

type RateLimitWire = {
  success: boolean
  remaining: number
  reset_ms: number
};

function failOpen(limit: number, windowMs: number, reason: string): RateLimitResult {
  // 一時障害 (network / 5xx) 限定。可用性を優先しユーザーをロックアウトしない。
  logger.warn(`[rate-limit] failing open: ${reason}`);
  return { success: true, remaining: limit, resetMs: windowMs };
}

function failClosed(windowMs: number, reason: string): RateLimitResult {
  // 設定/契約エラー (4xx: service token 不一致など) は保護を黙って無効化せず拒否する。
  logger.error(`[rate-limit] failing closed: ${reason}`);
  return { success: false, remaining: 0, resetMs: windowMs };
}

/**
 * @param key      識別キー（例: "auth:<ip>"）
 * @param limit    ウィンドウ内の最大リクエスト数
 * @param windowMs ウィンドウ幅（ミリ秒）
 */
export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  let res: Response;
  try {
    res = await goFetch("/internal/rate-limit/check", {
      method: "POST",
      body: { key, limit, window_ms: windowMs },
    });
  }
  catch (error) {
    return failOpen(limit, windowMs, `backend unreachable: ${error instanceof Error ? error.message : "unknown"}`);
  }

  if (!res.ok) {
    // 5xx は backend / Redis の一時障害とみなし fail-open。
    // 4xx (401/403 = service token 設定ミス, 400 = 契約不一致) は恒久的な
    // 設定エラーなので、レート制限を黙って無効化せず fail-closed にする。
    if (res.status >= 500) {
      return failOpen(limit, windowMs, `backend status ${res.status}`);
    }
    return failClosed(windowMs, `backend rejected request: ${res.status}`);
  }

  let data: Partial<RateLimitWire>;
  try {
    data = (await res.json()) as Partial<RateLimitWire>;
  }
  catch {
    return failOpen(limit, windowMs, "invalid backend response");
  }

  if (typeof data?.success !== "boolean") {
    return failOpen(limit, windowMs, "malformed backend response");
  }

  return {
    success: data.success,
    remaining: typeof data.remaining === "number" ? data.remaining : 0,
    resetMs: typeof data.reset_ms === "number" ? data.reset_ms : windowMs,
  };
}

/**
 * 認証エンドポイント用のデフォルト設定。
 * 同一 IP から 1 分間に 10 リクエストまで。
 */
export async function checkAuthRateLimit(ip: string): Promise<RateLimitResult> {
  return checkRateLimit(`auth:${ip}`, 10, 60_000);
}
