import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE, clearAuthCookie } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { supabaseAdmin } from "@/lib/supabase/server";

import "server-only";

export async function GET(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  try {
    const token = request.cookies.get(AUTH_ACCESS_TOKEN_COOKIE)?.value;
    if (!token) {
      return AppResponse(...ErrResp.parse({ code: 401, message: "Unauthorized" }));
    }

    const { user } = await verifyBearer(token);
    const supabase = supabaseAdmin();
    const { data: profile } = await supabase
      .from("profiles")
      .select("user_name, display_name, avatar_url, plan")
      .eq("id", user.id)
      .single();

    return AppResponse({
      token,
      user,
      profile: profile ?? null,
    });
  }
  catch (error) {
    const response = AppResponse(...ErrResp.parse({ code: 401, message: "Unauthorized" }), error);
    clearAuthCookie(response);
    return response;
  }
}
