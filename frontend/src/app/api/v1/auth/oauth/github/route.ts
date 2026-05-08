import type { NextRequest } from "next/server";
import { sanitizeRedirect } from "@v1/(lib)/redirect";
import { cookies } from "next/headers";

import { NextResponse } from "next/server";
import { getCallbackUrl, oauthConfig } from "@/lib/oauth/config";

import { generateState } from "@/lib/oauth/pkce";

import "server-only";

/**
 * GitHub OAuth 認可エンドポイント。
 *
 * Google 側 (api/v1/auth/oauth/google/route.ts) と異なり PKCE は使わない。
 * GitHub の OAuth 2.0 実装は PKCE をオプション扱いとしており、
 * 機密クライアント (server-side client_secret 利用) では code_verifier が
 * セキュリティ要件として必須にはなっていないため。
 * state Cookie による CSRF 保護のみで運用する。
 *
 * 将来 GitHub 側で PKCE が必須化される、またはモバイル (public client) で
 * 利用するケースが出た場合は generatePKCE() で code_verifier を併用すること。
 */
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
