import type { User } from "@supabase/supabase-js";

import "server-only";

/**
 * email でユーザーを取得する。
 *
 * supabase-js の `auth.admin.listUsers` は filter パラメータを SDK が透過しないため、
 * GoTrue Admin REST API (`/auth/v1/admin/users?filter=...`) を直接叩く。
 * GoTrue 側は `email ILIKE '%filter%'` の部分一致なので、戻り値は JS 側で
 * 完全一致を検証する。
 */
export async function findUserByEmail(email: string): Promise<User | null> {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }

  const filter = encodeURIComponent(email);
  const response = await fetch(
    `${url}/auth/v1/admin/users?filter=${filter}&per_page=20`,
    {
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
      },
    },
  );

  if (!response.ok) {
    throw new Error(
      `findUserByEmail failed: ${response.status} ${response.statusText}`,
    );
  }

  const payload = (await response.json()) as { users?: User[] };
  const normalized = email.toLowerCase();
  return (
    payload.users?.find(u => u.email?.toLowerCase() === normalized) ?? null
  );
}
