import type { NextRequest } from "next/server";

import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { AUTH_REFRESH_TOKEN_COOKIE, clearAllAuthCookies } from "@v1/(lib)/authCookie";
import { supabaseServer } from "@/lib/supabase/server";

import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  // 漏洩した refresh token を Supabase 側でも無効化する。
  // Cookie のクリアだけでは、攻撃者が既に控えた refresh token で
  // 新しい session を作り続けられてしまう。
  const refreshToken = request.cookies.get(AUTH_REFRESH_TOKEN_COOKIE)?.value;
  if (refreshToken) {
    try {
      const supabase = supabaseServer();
      // setSession で refresh_token を SDK に握らせ signOut で revoke する
      await supabase.auth.setSession({
        access_token: "",
        refresh_token: refreshToken,
      });
      await supabase.auth.signOut();
    }
    catch (error) {
      // signOut 失敗は致命ではない（Cookie クリアは成功させる）。ログだけ残す。
      logger.warn("auth/signout: supabase signOut failed", error);
    }
  }

  const response = AppResponse({ ok: true });
  clearAllAuthCookies(response);
  return response;
}
