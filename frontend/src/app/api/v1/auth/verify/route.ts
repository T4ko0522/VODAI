import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { isOTPExpired } from "@/lib/otp";
import { supabaseAdmin } from "@/lib/supabase/server";

import { VerifyRequestSchema } from "./schema";

import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  try {
    const body = await request.json();
    const parsed = VerifyRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const { email, token } = parsed.data;
    const supabase = supabaseAdmin();

    // OTP検証
    const { data: verifications, error: selectError } = await supabase
      .from("email_verifications")
      .select("*")
      .eq("email", email)
      .eq("token", token)
      .limit(1);

    if (selectError) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "Database error" }),
        selectError,
      );
    }

    const verification = verifications?.[0];

    if (!verification) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "Invalid verification code" }),
      );
    }

    if (isOTPExpired(new Date(verification.expires_at))) {
      await supabase
        .from("email_verifications")
        .delete()
        .eq("id", verification.id);

      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "Verification code expired" }),
      );
    }

    // Supabase Admin APIでユーザー作成（メール確認済みとして）
    const { data: userData, error: createError } = await supabase.auth.admin.createUser({
      email: verification.email,
      password: verification.password,
      user_metadata: { username: verification.username },
      email_confirm: true,
    });

    if (createError) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: createError.message }),
        createError,
      );
    }

    // 検証レコード削除
    await supabase
      .from("email_verifications")
      .delete()
      .eq("id", verification.id);

    return AppResponse({
      user: userData.user,
    });
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
