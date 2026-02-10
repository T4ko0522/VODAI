import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import {
  AUTH_ACCESS_TOKEN_COOKIE,
  AUTH_REFRESH_TOKEN_COOKIE,
  clearAllAuthCookies,
  setAuthTokens,
} from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { formatPlan } from "@v1/profile/schema";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";

import "server-only";

export async function GET(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  const accessToken = request.cookies.get(AUTH_ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = request.cookies.get(AUTH_REFRESH_TOKEN_COOKIE)?.value;

  // 両方のトークンがない場合は401
  if (!accessToken && !refreshToken) {
    return AppResponse(...ErrResp.parse({ code: 401, message: "Unauthorized" }));
  }

  // access_token がある場合、まず検証を試行
  if (accessToken) {
    try {
      const { user } = await verifyBearer(accessToken);
      const supabase = supabaseAdmin();
      const { data: profile } = await supabase
        .from("profiles")
        .select("user_name, display_name, avatar_url, plan, updated_at")
        .eq("id", user.id)
        .single();

      return AppResponse({
        token: accessToken,
        user,
        profile: profile
          ? {
              ...profile,
              plan: formatPlan(profile.plan),
            }
          : null,
      });
    }
    catch {
      // access_token が無効な場合、下の refresh 処理へ
    }
  }

  // refresh_token でリフレッシュを試行
  if (!refreshToken) {
    const response = AppResponse(
      ...ErrResp.parse({ code: 401, message: "Session expired" }),
    );
    clearAllAuthCookies(response);
    return response;
  }

  try {
    const supabase = supabaseServer();
    const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession({
      refresh_token: refreshToken,
    });

    if (refreshError || !refreshData.session || !refreshData.user) {
      const response = AppResponse(
        ...ErrResp.parse({ code: 401, message: "Session expired. Please sign in again." }),
      );
      clearAllAuthCookies(response);
      return response;
    }

    // リフレッシュ成功: プロフィールを取得
    const supabaseWithAdmin = supabaseAdmin();
    const { data: profile } = await supabaseWithAdmin
      .from("profiles")
      .select("user_name, display_name, avatar_url, plan, updated_at")
      .eq("id", refreshData.user.id)
      .single();

    // 新しいトークンで Cookie を更新してレスポンスを返却
    const response = AppResponse({
      token: refreshData.session.access_token,
      user: refreshData.user,
      profile: profile
        ? {
            ...profile,
            plan: formatPlan(profile.plan),
          }
        : null,
      refreshed: true,
    });

    setAuthTokens(
      response,
      refreshData.session.access_token,
      refreshData.session.refresh_token,
    );

    return response;
  }
  catch (error) {
    const response = AppResponse(
      ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
      error,
    );
    clearAllAuthCookies(response);
    return response;
  }
}
