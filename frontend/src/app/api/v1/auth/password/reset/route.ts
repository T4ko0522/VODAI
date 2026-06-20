import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { setAuthTokens } from "@v1/(lib)/authCookie";
import { checkAuthRateLimit } from "@v1/(lib)/rate-limit";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { supabaseServer } from "@/lib/supabase/server";

import { ResetPasswordRequestSchema } from "./schema";

import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = await checkAuthRateLimit(ip);
  if (!rl.success) {
    return AppResponse(...ErrResp.parse({ code: 429, message: "Too many requests" }));
  }

  try {
    const body = await request.json();
    const parsed = ResetPasswordRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const supabase = supabaseServer();
    const { access_token, refresh_token, password } = parsed.data;

    const { data: sessionData, error: setSessionError } = await supabase.auth.setSession({
      access_token,
      refresh_token,
    });

    if (setSessionError || !sessionData.session || !sessionData.user) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Invalid or expired reset link" }),
        setSessionError ?? null,
      );
    }

    const { data: userData, error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError || !userData.user) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "Failed to reset password" }),
        updateError ?? null,
      );
    }

    // パスワード更新成功。Cookie のみを更新し、レスポンスはステータスのみ返す
    // （生の user / session オブジェクトはレスポンスに載せない）。
    const response = AppResponse({
      message: "Password has been reset successfully",
    });
    setAuthTokens(response, sessionData.session.access_token, sessionData.session.refresh_token);
    return response;
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
