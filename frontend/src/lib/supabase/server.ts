import { createClient } from "@supabase/supabase-js";

import "server-only";

/**
 * Server Component / Route Handler 向けの Supabase クライアント。
 *
 * 本プロジェクトでは Cookie への session 反映を {@link setAuthTokens}
 * で手動管理しており、`@supabase/ssr` の `createServerClient` に伴う
 * 自動 Cookie 連動を意図的に使っていない。`getUser(token)` のように
 * トークンを引数で渡す検証ユースケースが大半のため、依存を増やさず
 * `@supabase/supabase-js` の `createClient` を直接使用する。
 *
 * 将来 Supabase の自動 session ストレージ機能 (例: PKCE flow を SDK に
 * 委譲) に移行する場合は `@supabase/ssr` への置き換えが必要になる。
 */
export function supabaseServer() {
  const url
    = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey
    = process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing SUPABASE_URL/SUPABASE_ANON_KEY or NEXT_PUBLIC_SUPABASE_URL/NEXT_PUBLIC_SUPABASE_ANON_KEY",
    );
  }

  return createClient(url, anonKey, {
    auth: { persistSession: false },
  });
}

/**
 * ユーザーの access token を載せた Supabase クライアント。
 *
 * anon key + `Authorization: Bearer <token>` で接続するため、Postgres 側の
 * RLS が `auth.uid()` を認識し、ユーザー本人の行のみにアクセスが絞られる。
 * service role を使わず RLS を効かせたい read 用途 (usage_events 集計等) で使う。
 */
export function supabaseUser(accessToken: string) {
  const url
    = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey
    = process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing SUPABASE_URL/SUPABASE_ANON_KEY or NEXT_PUBLIC_SUPABASE_URL/NEXT_PUBLIC_SUPABASE_ANON_KEY",
    );
  }

  return createClient(url, anonKey, {
    auth: { persistSession: false },
    global: {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  });
}

export function supabaseAdmin() {
  const url
    = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY",
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false },
  });
}

export default supabaseServer;
