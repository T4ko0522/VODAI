import type { NextResponse } from "next/server";

import "server-only";

export const AUTH_ACCESS_TOKEN_COOKIE = "vodai_at";
export const AUTH_REFRESH_TOKEN_COOKIE = "vodai_rt";

const ACCESS_TOKEN_MAX_AGE = 60 * 60 * 12; // 12時間（Supabase JWT期限と同じ）
const REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 30; // 30日間

export function setAuthCookie(response: NextResponse, accessToken: string) {
  response.cookies.set({
    name: AUTH_ACCESS_TOKEN_COOKIE,
    value: accessToken,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_TOKEN_MAX_AGE,
  });
}

export function setRefreshTokenCookie(response: NextResponse, refreshToken: string) {
  response.cookies.set({
    name: AUTH_REFRESH_TOKEN_COOKIE,
    value: refreshToken,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: REFRESH_TOKEN_MAX_AGE,
  });
}

export function setAuthTokens(
  response: NextResponse,
  accessToken: string,
  refreshToken: string,
) {
  setAuthCookie(response, accessToken);
  setRefreshTokenCookie(response, refreshToken);
}

export function clearAuthCookie(response: NextResponse) {
  response.cookies.set({
    name: AUTH_ACCESS_TOKEN_COOKIE,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
  });
}

export function clearAllAuthCookies(response: NextResponse) {
  clearAuthCookie(response);
  response.cookies.set({
    name: AUTH_REFRESH_TOKEN_COOKIE,
    value: "",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(0),
  });
}
