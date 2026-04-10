import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { setAuthTokens } from "@v1/(lib)/authCookie";
import { checkAuthRateLimit } from "@v1/(lib)/rate-limit";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { formatPlan } from "@v1/profile/schema";
import { supabaseServer } from "@/lib/supabase/server";

import { SigninRequestSchema } from "./schema";

import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = checkAuthRateLimit(ip);
  if (!rl.success) {
    return AppResponse(...ErrResp.parse({ code: 429, message: "Too many requests" }));
  }

  try {
    const body = await request.json();
    const parsed = SigninRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const { email, password } = parsed.data;
    const supabase = supabaseServer();

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: error.message }),
        error,
      );
    }

    if (!data.user || !data.session) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Authentication failed" }),
      );
    }

    // プロフィール情報を取得
    const { data: profile } = await supabase
      .from("profiles")
      .select("user_name, display_name, avatar_url, plan, updated_at")
      .eq("id", data.user.id)
      .single();

    const response = AppResponse({
      user: data.user,
      session: data.session,
      profile: profile
        ? {
            ...profile,
            plan: formatPlan(profile.plan),
          }
        : null,
    });
    setAuthTokens(response, data.session.access_token, data.session.refresh_token);
    return response;
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
