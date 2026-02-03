import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { supabaseServer } from "@/lib/supabase/server";

import { SigninRequestSchema } from "./schema";

import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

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
      .select("display_name, avatar_url")
      .eq("id", data.user.id)
      .single();

    return AppResponse({
      user: data.user,
      session: data.session,
      profile: profile ?? null,
    });
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
