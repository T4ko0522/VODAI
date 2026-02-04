import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getCallbackUrl, oauthConfig } from "@/lib/oauth/config";
import { generateState } from "@/lib/oauth/pkce";

import "server-only";

/** リダイレクト先として許可するパスのみ（相対・//禁止） */
function sanitizeRedirect(value: string | null): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) {
    return null;
  }
  return value;
}

export async function GET(request: NextRequest) {
  const config = oauthConfig.github;

  // State生成（CSRF対策）
  const state = generateState();

  // Cookieに保存（コールバックで検証用）
  const cookieStore = await cookies();

  const redirectTo = sanitizeRedirect(request.nextUrl.searchParams.get("redirect"));
  if (redirectTo) {
    cookieStore.set("oauth_redirect", redirectTo, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 10, // 10分
    });
  }

  cookieStore.set("oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 10, // 10分
  });

  // 認可URLを構築
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: getCallbackUrl("github"),
    scope: config.scopes.join(" "),
    state,
    allow_signup: "true",
  });

  const authorizeUrl = `${config.authorizeUrl}?${params.toString()}`;

  return NextResponse.redirect(authorizeUrl);
}
