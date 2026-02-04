import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { generateAvatarPng } from "@/lib/avatar";
import { getBaseUrl, getCallbackUrl, oauthConfig } from "@/lib/oauth/config";
import { verifyState } from "@/lib/oauth/pkce";
import { supabaseAdmin } from "@/lib/supabase/server";

import "server-only";

type GitHubUser = {
  id: number
  login: string
  name: string | null
  email: string | null
  avatar_url: string
};

type GitHubEmail = {
  email: string
  primary: boolean
  verified: boolean
};

function buildUserName(seed: string, uniqueSeed: string): string {
  const normalized = seed
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  const safeBase = normalized || "user";
  const suffix = uniqueSeed.toLowerCase().slice(-6);
  const maxBaseLen = Math.max(3, 32 - suffix.length - 1);
  return `${safeBase.slice(0, maxBaseLen)}_${suffix}`;
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");

  const baseUrl = getBaseUrl();
  const cookieStore = await cookies();
  const storedState = cookieStore.get("oauth_state")?.value;

  // エラーチェック
  if (error) {
    console.error("GitHub OAuth error:", error);
    return NextResponse.redirect(`${baseUrl}/signin?error=oauth_denied`);
  }

  if (!code) {
    return NextResponse.redirect(`${baseUrl}/signin?error=no_code`);
  }

  // State検証（CSRF対策）
  if (!verifyState(storedState, state)) {
    return NextResponse.redirect(`${baseUrl}/signin?error=invalid_state`);
  }

  // リダイレクト先を取得してからCookieを削除
  const redirectPath = cookieStore.get("oauth_redirect")?.value;
  cookieStore.delete("oauth_state");
  cookieStore.delete("oauth_redirect");

  try {
    // 1. 認可コードをアクセストークンに交換
    const tokenResponse = await fetch(oauthConfig.github.tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: JSON.stringify({
        client_id: oauthConfig.github.clientId,
        client_secret: oauthConfig.github.clientSecret,
        code,
        redirect_uri: getCallbackUrl("github"),
      }),
    });

    const tokenData = await tokenResponse.json();

    if (tokenData.error) {
      console.error("GitHub token error:", tokenData.error);
      return NextResponse.redirect(`${baseUrl}/signin?error=token_failed`);
    }

    const accessToken = tokenData.access_token;

    // 2. ユーザー情報を取得
    const userResponse = await fetch(oauthConfig.github.userInfoUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });

    const githubUser: GitHubUser = await userResponse.json();

    // 3. メールアドレスを取得（プライマリメール）
    let email = githubUser.email;

    if (!email) {
      const emailResponse = await fetch(oauthConfig.github.userEmailUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
      });

      const emails: GitHubEmail[] = await emailResponse.json();
      const primaryEmail = emails.find(e => e.primary && e.verified);
      email
        = primaryEmail?.email || emails.find(e => e.verified)?.email || null;
    }

    if (!email) {
      return NextResponse.redirect(`${baseUrl}/signin?error=no_email`);
    }

    const supabase = supabaseAdmin();
    const userName = buildUserName(githubUser.login || email.split("@")[0], githubUser.id.toString());
    const displayName = userName;

    // 4. Supabase Authでユーザーを検索
    const { data: existingUsers } = await supabase.auth.admin.listUsers();
    const existingUser = existingUsers.users.find(u => u.email === email);

    let userId: string;

    if (existingUser) {
      // 既存ユーザー：メタデータを更新
      userId = existingUser.id;
      await supabase.auth.admin.updateUserById(userId, {
        user_metadata: {
          ...existingUser.user_metadata,
          github_id: githubUser.id.toString(),
          github_username: githubUser.login,
          user_name: existingUser.user_metadata?.user_name || userName,
          username: existingUser.user_metadata?.username || userName,
          name: existingUser.user_metadata?.name || displayName,
          avatar_url:
            existingUser.user_metadata?.avatar_url || githubUser.avatar_url,
        },
      });
    }
    else {
      // 新規ユーザーを作成
      const { data: newUser, error: createError }
        = await supabase.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: {
            github_id: githubUser.id.toString(),
            github_username: githubUser.login,
            user_name: userName,
            username: userName,
            name: displayName,
            avatar_url: githubUser.avatar_url,
            provider: "github",
          },
        });

      if (createError || !newUser.user) {
        console.error("Failed to create user:", createError);
        return NextResponse.redirect(`${baseUrl}/signin?error=create_failed`);
      }

      userId = newUser.user.id;

      let avatarUrl = githubUser.avatar_url;

      // GitHubアバターがない場合は生成してSupabase Storageにアップロード
      if (!avatarUrl) {
        const avatarPng = await generateAvatarPng(displayName);
        const avatarPath = `avatars/${userId}.png`;

        const { error: uploadError } = await supabase.storage
          .from("avatars")
          .upload(avatarPath, avatarPng, {
            contentType: "image/png",
            upsert: true,
          });

        if (!uploadError) {
          const { data: publicUrl } = supabase.storage
            .from("avatars")
            .getPublicUrl(avatarPath);
          avatarUrl = publicUrl.publicUrl;
        }
      }

      await supabase.from("profiles").upsert({
        id: userId,
        user_name: userName,
        display_name: displayName,
        avatar_url: avatarUrl || "",
        plan: "free",
      }, { onConflict: "id" });
    }

    // 5. マジックリンクでセッションを生成
    const { data: linkData, error: linkError }
      = await supabase.auth.admin.generateLink({
        type: "magiclink",
        email,
      });

    if (linkError || !linkData.properties?.hashed_token) {
      console.error("Failed to generate link:", linkError);
      return NextResponse.redirect(`${baseUrl}/signin?error=session_failed`);
    }

    // トークンを使ってセッションを取得
    const tokenHash = linkData.properties.hashed_token;
    const { data: sessionData, error: sessionError }
      = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: "magiclink",
      });

    if (sessionError || !sessionData.session) {
      console.error("Failed to verify OTP:", sessionError);
      return NextResponse.redirect(`${baseUrl}/signin?error=session_failed`);
    }

    // 6. セッションCookieを設定してリダイレクト（oauth_redirect があればそこへ）
    const successUrl = redirectPath && redirectPath.startsWith("/") && !redirectPath.startsWith("//")
      ? `${baseUrl}${redirectPath}`
      : `${baseUrl}/`;
    const response = NextResponse.redirect(successUrl);

    response.cookies.set({
      name: "vodai_at",
      value: sessionData.session.access_token,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7, // 7日間
    });

    return response;
  }
  catch (error) {
    console.error("GitHub OAuth callback error:", error);
    return NextResponse.redirect(`${baseUrl}/signin?error=callback_failed`);
  }
}
