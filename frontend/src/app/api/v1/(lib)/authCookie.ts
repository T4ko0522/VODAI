import type { NextResponse } from "next/server";

import "server-only";

export const AUTH_ACCESS_TOKEN_COOKIE = "vodai_at";

export function setAuthCookie(response: NextResponse, accessToken: string) {
  response.cookies.set({
    name: AUTH_ACCESS_TOKEN_COOKIE,
    value: accessToken,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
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
