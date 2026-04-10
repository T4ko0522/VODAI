import type { NextRequest } from "next/server";

import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { setAuthTokens } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { formatPlan } from "@v1/profile/schema";
import { generateAvatarPng } from "@/lib/avatar";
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

    const userName = verification.username || email.split("@")[0];
    const displayName = userName;

    // Supabase Admin APIでユーザー作成（メール確認済みとして）
    const { data: userData, error: createError } = await supabase.auth.admin.createUser({
      email: verification.email,
      password: verification.password,
      user_metadata: {
        user_name: userName,
        username: userName,
        name: displayName,
      },
      email_confirm: true,
    });

    if (createError) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: createError.message }),
        createError,
      );
    }

    const userId = userData.user.id;

    // アバターPNG生成・アップロード
    const avatarBuffer = await generateAvatarPng(displayName || userName);
    const avatarPath = `${userId}/avatar.png`;

    const { error: uploadError } = await supabase.storage
      .from("avatars")
      .upload(avatarPath, avatarBuffer, {
        contentType: "image/png",
        upsert: true,
      });

    if (uploadError) {
      logger.error("Avatar upload failed:", uploadError);
    }
    else {
      // プロフィールにアバターURLを保存
      const { data: { publicUrl } } = supabase.storage
        .from("avatars")
        .getPublicUrl(avatarPath);

      await supabase
        .from("profiles")
        .update({ avatar_url: publicUrl })
        .eq("id", userId);
    }

    // 検証レコード削除
    await supabase
      .from("email_verifications")
      .delete()
      .eq("id", verification.id);

    // 作成したユーザーでサインインしてセッションを取得
    const { data: signInData, error: signInError } = await supabase.auth.signInWithPassword({
      email: verification.email,
      password: verification.password,
    });

    if (signInError || !signInData.session) {
      // ユーザーは作成済みなので、サインインページへ誘導
      return AppResponse({
        user: userData.user,
        session: null,
        profile: null,
        message: "User created. Please sign in.",
      });
    }

    // プロフィール情報を取得
    const { data: profile } = await supabase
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
