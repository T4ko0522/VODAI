import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { checkAuthRateLimit } from "@v1/(lib)/rate-limit";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { sendPasswordResetEmail } from "@/lib/email/send-password-reset";
import { supabaseAdmin } from "@/lib/supabase/server";

import { ForgotPasswordRequestSchema } from "./schema";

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
    const parsed = ForgotPasswordRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const email = parsed.data.email;
    const supabase = supabaseAdmin();
    const { data, error } = await supabase.auth.admin.generateLink({
      type: "recovery",
      email,
      options: {
        redirectTo: `${baseUrl}/reset-password`,
      },
    });

    if (error) {
      const msg = error.message.toLowerCase();
      if (msg.includes("user not found")) {
        return AppResponse({
          message: "If this email exists, a password reset link has been sent.",
        });
      }
      return AppResponse(...ErrResp.parse({ code: 500, message: "Failed to process password reset request" }), error);
    }

    const resetUrl = data.properties?.action_link;
    if (!resetUrl) {
      return AppResponse(...ErrResp.parse({ code: 500, message: "Failed to create reset link" }));
    }

    const username = String(
      data.user?.user_metadata?.user_name
      ?? data.user?.user_metadata?.username
      ?? data.user?.user_metadata?.name
      ?? email.split("@")[0],
    );
    await sendPasswordResetEmail({ to: email, username, resetUrl });

    return AppResponse({
      message: "If this email exists, a password reset link has been sent.",
    });
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
