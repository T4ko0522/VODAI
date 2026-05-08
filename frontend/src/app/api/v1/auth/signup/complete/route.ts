import type { NextRequest } from "next/server";

import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { setAuthTokens } from "@v1/(lib)/authCookie";
import { checkAuthRateLimit } from "@v1/(lib)/rate-limit";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { formatPlan } from "@v1/profile/schema";
import { generateAvatarPng } from "@/lib/avatar";
import { isOTPExpired } from "@/lib/otp";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";

import { SignupCompleteRequestSchema } from "./schema";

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
    const parsed = SignupCompleteRequestSchema.safeParse(body);

    if (!parsed.success) {
      return AppResponse(...ErrResp.parse(400), parsed.error.flatten());
    }

    const { email, completion_token: completionToken, password } = parsed.data;
    const admin = supabaseAdmin();

    const { data: verifications, error: selectError } = await admin
      .from("email_verifications")
      .select("*")
      .eq("email", email)
      .eq("completion_token", completionToken)
      .limit(1);

    if (selectError) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "Database error" }),
        selectError,
      );
    }

    const verification = verifications?.[0];

    if (!verification || !verification.verified_at) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "Invalid completion token" }),
      );
    }

    if (isOTPExpired(new Date(verification.expires_at))) {
      await admin
        .from("email_verifications")
        .delete()
        .eq("id", verification.id);

      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "Completion token expired" }),
      );
    }

    const userName: string = verification.username || email.split("@")[0];
    const displayName = userName;

    const { data: userData, error: createError } = await admin.auth.admin.createUser({
      email: verification.email,
      password,
      user_metadata: {
        user_name: userName,
        username: userName,
        name: displayName,
      },
      email_confirm: true,
    });

    if (createError || !userData?.user) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: createError?.message ?? "Failed to create user" }),
        createError,
      );
    }

    const userId = userData.user.id;

    const avatarBuffer = await generateAvatarPng(displayName);
    const avatarPath = `${userId}/avatar.png`;

    const { error: uploadError } = await admin.storage
      .from("avatars")
      .upload(avatarPath, avatarBuffer, {
        contentType: "image/png",
        upsert: true,
      });

    if (uploadError) {
      logger.error("Avatar upload failed:", uploadError);
    }
    else {
      const { data: { publicUrl } } = admin.storage
        .from("avatars")
        .getPublicUrl(avatarPath);

      const { error: profileUpdateError } = await admin
        .from("profiles")
        .update({ avatar_url: publicUrl })
        .eq("id", userId);

      if (profileUpdateError) {
        logger.error("Profile avatar update failed:", profileUpdateError);
      }
    }

    await admin
      .from("email_verifications")
      .delete()
      .eq("id", verification.id);

    const supabase = supabaseServer();
    const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
      email: verification.email,
      password,
    });

    if (signInError || !signInData.session || !signInData.user) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "User created but sign-in failed. Please sign in." }),
        signInError ?? null,
      );
    }

    const { data: profile } = await admin
      .from("profiles")
      .select("user_name, display_name, avatar_url, plan, updated_at")
      .eq("id", signInData.user.id)
      .single();

    const response = AppResponse({
      user: signInData.user,
      session: signInData.session,
      profile: profile
        ? {
            ...profile,
            plan: formatPlan(profile.plan),
          }
        : null,
    });
    setAuthTokens(response, signInData.session.access_token, signInData.session.refresh_token);
    return response;
  }
  catch (error) {
    const logPayload = error instanceof Error
      ? { name: error.name, message: error.message }
      : { unknown: String(error) };
    return AppResponse(...ErrResp.parse(500), logPayload);
  }
}
