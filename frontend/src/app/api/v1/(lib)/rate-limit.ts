import "server-only";

/**
 * インメモリ sliding-window レート制限。
 * 単一プロセス向け。水平スケール時は Redis ベースに置き換える。
 */

type WindowEntry = {
  /**
   * このエントリの有効ウィンドウ幅。エントリごとに保持し、
   *  異なる windowMs を持つ別エンドポイントが同じ store を共有しても
   *  互いに誤って削除しないようにする。
   */
  windowMs: number
  timestamps: number[]
};

const store = new Map<string, WindowEntry>();

// 定期的に古いエントリを掃除（メモリリーク防止）
const CLEANUP_INTERVAL_MS = 60_000;
let lastCleanup = Date.now();

function cleanup() {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL_MS)
    return;
  lastCleanup = now;

  for (const [key, entry] of store) {
    const cutoff = now - entry.windowMs;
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
  cleanup();

  const now = Date.now();
  const cutoff = now - windowMs;

  let entry = store.get(key);
  if (!entry) {
    entry = { windowMs, timestamps: [] };
    store.set(key, entry);
  }
  else {
    // 同一 key の windowMs が変わるユースケース（テスト等）でも壊れないよう更新
    entry.windowMs = windowMs;
  }

  // ウィンドウ外のタイムスタンプを除去
  entry.timestamps = entry.timestamps.filter(t => t > cutoff);

  if (entry.timestamps.length >= limit) {
    const oldest = entry.timestamps[0] ?? now;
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
