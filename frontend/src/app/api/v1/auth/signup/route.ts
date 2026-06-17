import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { checkAuthRateLimit } from "@v1/(lib)/rate-limit";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { sendVerificationEmail } from "@/lib/email/send-verification";
import { generateOTP, getOTPExpiration } from "@/lib/otp";
import { supabaseAdmin } from "@/lib/supabase/server";

import { SignupRequestSchema } from "./schema";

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
    const parsed = SignupRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const { email, username } = parsed.data;
    const supabase = supabaseAdmin();

    // 既存の未検証OTPを削除
    await supabase
      .from("email_verifications")
      .delete()
      .eq("email", email);

    // OTP生成・保存（パスワードは保存しない: verify 後に別 API で設定）
    const token = generateOTP();
    const expiresAt = getOTPExpiration(10);

    const { error: insertError } = await supabase
      .from("email_verifications")
      .insert({
        email,
        token,
        username,
        expires_at: expiresAt.toISOString(),
      });

    if (insertError) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "Failed to create verification" }),
        insertError,
      );
    }

    // カスタムメール送信
    await sendVerificationEmail({
      to: email,
      username,
      code: token,
    });

    return AppResponse({
      message: "Verification email sent",
      email,
    });
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
