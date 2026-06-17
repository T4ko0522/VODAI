import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { checkAuthRateLimit } from "@v1/(lib)/rate-limit";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { sendVerificationEmail } from "@/lib/email/send-verification";
import { generateOTP, getOTPExpiration } from "@/lib/otp";
import { supabaseAdmin } from "@/lib/supabase/server";

import { ResendRequestSchema } from "./schema";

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
    const parsed = ResendRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const { email } = parsed.data;
    const supabase = supabaseAdmin();

    const { data: rows, error: selectError } = await supabase
      .from("email_verifications")
      .select("id, username, verified_at")
      .eq("email", email)
      .limit(1);

    if (selectError) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "Database error" }),
        selectError,
      );
    }

    const verification = rows?.[0];
    if (!verification) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "No pending verification found" }),
      );
    }

    if (verification.verified_at) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "Email already verified" }),
      );
    }

    const newToken = generateOTP();
    const newExpiresAt = getOTPExpiration(10);

    const { error: updateError } = await supabase
      .from("email_verifications")
      .update({
        token: newToken,
        expires_at: newExpiresAt.toISOString(),
      })
      .eq("id", verification.id);

    if (updateError) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "Failed to refresh OTP" }),
        updateError,
      );
    }

    await sendVerificationEmail({
      to: email,
      username: verification.username || email.split("@")[0],
      code: newToken,
    });

    return AppResponse({ message: "Verification email resent" });
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
