import type { NextRequest } from "next/server";

import { randomBytes } from "node:crypto";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { checkAuthRateLimit } from "@v1/(lib)/rate-limit";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { isOTPExpired } from "@/lib/otp";
import { supabaseAdmin } from "@/lib/supabase/server";

import { VerifyRequestSchema } from "./schema";

import "server-only";

const COMPLETION_TOKEN_TTL_MIN = 30;

function generateCompletionToken(): string {
  return randomBytes(32).toString("hex");
}

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  // 6 桁 OTP の総当たり攻撃を抑止する rate-limit
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const rl = await checkAuthRateLimit(ip);
  if (!rl.success) {
    return AppResponse(...ErrResp.parse({ code: 429, message: "Too many requests" }));
  }

  try {
    const body = await request.json();
    const parsed = VerifyRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const { email, token } = parsed.data;
    const supabase = supabaseAdmin();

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

    // OTP 認証完了。パスワード設定用の completion_token を発行する。
    const completionToken = generateCompletionToken();
    const completionExpiresAt = new Date(
      Date.now() + COMPLETION_TOKEN_TTL_MIN * 60 * 1000,
    );

    const { error: updateError } = await supabase
      .from("email_verifications")
      .update({
        verified_at: new Date().toISOString(),
        completion_token: completionToken,
        // expires_at を completion_token の TTL に揃え、レコードの寿命を延長する
        expires_at: completionExpiresAt.toISOString(),
      })
      .eq("id", verification.id);

    if (updateError) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "Failed to mark verification" }),
        updateError,
      );
    }

    return AppResponse({
      email: verification.email,
      completion_token: completionToken,
      expires_at: completionExpiresAt.toISOString(),
    });
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
