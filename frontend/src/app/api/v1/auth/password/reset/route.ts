import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { setAuthTokens } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { supabaseServer } from "@/lib/supabase/server";

import { ResetPasswordRequestSchema } from "./schema";

import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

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

    const { data: profile } = await supabase
      .from("profiles")
      .select("user_name, display_name, avatar_url, plan, updated_at")
      .eq("id", userData.user.id)
      .single();

    const response = AppResponse({
      message: "Password has been reset successfully",
      user: userData.user,
      session: sessionData.session,
      profile: profile ?? null,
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
