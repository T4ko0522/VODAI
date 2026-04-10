import "server-only";

/**
 * インメモリ sliding-window レート制限。
 * 単一プロセス向け。水平スケール時は Redis ベースに置き換える。
 */

type WindowEntry = {
  timestamps: number[]
};

const store = new Map<string, WindowEntry>();

// 定期的に古いエントリを掃除（メモリリーク防止）
const CLEANUP_INTERVAL_MS = 60_000;
let lastCleanup = Date.now();

function cleanup(windowMs: number) {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL_MS)
    return;
  lastCleanup = now;

  const cutoff = now - windowMs;
  for (const [key, entry] of store) {
    entry.timestamps = entry.timestamps.filter(t => t > cutoff);
    if (entry.timestamps.length === 0)
      store.delete(key);
  }
}

export type RateLimitResult = {
  success: boolean
  remaining: number
  resetMs: number
};

/**
 * @param key     識別キー（例: IP アドレス）
 * @param limit   ウィンドウ内の最大リクエスト数
 * @param windowMs ウィンドウ幅（ミリ秒）
 */
export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  cleanup(windowMs);

  const now = Date.now();
  const cutoff = now - windowMs;

  let entry = store.get(key);
  if (!entry) {
    entry = { timestamps: [] };
    store.set(key, entry);
  }

  // ウィンドウ外のタイムスタンプを除去
  entry.timestamps = entry.timestamps.filter(t => t > cutoff);

  if (entry.timestamps.length >= limit) {
    const oldest = entry.timestamps[0];
    return {
      success: false,
      remaining: 0,
      resetMs: oldest + windowMs - now,
    };
  }

  entry.timestamps.push(now);
  return {
    success: true,
    remaining: limit - entry.timestamps.length,
    resetMs: windowMs,
  };
}

/**
 * 認証エンドポイント用のデフォルト設定。
 * 同一 IP から 1分間に 10 リクエストまで。
 */
export function checkAuthRateLimit(ip: string): RateLimitResult {
  return checkRateLimit(`auth:${ip}`, 10, 60_000);
}
