import "server-only";

/**
 * リダイレクト先パスを検証する。
 * オープンリダイレクト攻撃を防止するため、以下を許可しない:
 * - 外部 URL（http://, https://）
 * - プロトコル相対パス（//evil.com）
 * - javascript: / data: スキーム
 * - 空文字や null
 *
 * 許可するのは `/` で始まる相対パスのみ。
 */
export function sanitizeRedirect(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.length === 0)
    return null;

  // 先頭の空白を除去してからチェック（" //evil.com" 対策）
  const trimmed = value.trim();

  if (!trimmed.startsWith("/"))
    return null;
  if (trimmed.startsWith("//"))
    return null;

  // javascript:, data:, vbscript: 等のスキームが含まれていないか
  // URL エンコードされた形式も検出するため、デコードしてから検査
  try {
    const decoded = decodeURIComponent(trimmed);
    if (/^[a-z][a-z0-9+.-]*:/i.test(decoded))
      return null;
  }
  catch {
    // デコード失敗 = 不正な値
    return null;
  }

  return trimmed;
}
