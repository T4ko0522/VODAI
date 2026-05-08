import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const AUTH_COOKIE = "vodai_at";

/** 認証不要な API パスプレフィックス */
const PUBLIC_API_PREFIXES = [
  "/api/v1/auth/signin",
  "/api/v1/auth/signup",
  "/api/v1/auth/verify",
  "/api/v1/auth/signout",
  "/api/v1/auth/resend",
  "/api/v1/auth/password",
  "/api/v1/auth/oauth",
  "/api/v1/auth/session",
];

/** 認証不要なページパス */
const PUBLIC_PAGE_PATHS = [
  "/signin",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify",
  "/landing",
];

/** 認証必須なページプレフィックス */
const AUTHED_PAGE_PREFIXES = [
  "/editor",
  "/dashboard",
  "/settings",
  "/billing",
  "/home",
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isPublicApiRoute(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some(prefix => pathname.startsWith(prefix));
}

function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGE_PATHS.includes(pathname);
}

function isApiRoute(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

function isAuthedPage(pathname: string): boolean {
  return AUTHED_PAGE_PREFIXES.some(prefix => pathname.startsWith(prefix));
}

/**
 * JWT の有効期限を簡易チェック。
 * 署名検証は行わない — 各 route handler の verifyBearer() が担当する。
 */
function isTokenExpired(token: string): boolean {
  try {
    const parts = token.split(".");
    const payloadSegment = parts[1];
    if (parts.length !== 3 || !payloadSegment)
      return true;
    const payload = JSON.parse(atob(payloadSegment));
    if (typeof payload.exp !== "number")
      return true;
    return payload.exp * 1000 < Date.now();
  }
  catch {
    return true;
  }
}

function hasValidToken(request: NextRequest): boolean {
  const token = request.cookies.get(AUTH_COOKIE)?.value;
  return !!token && !isTokenExpired(token);
}

// ---------------------------------------------------------------------------
// Proxy
// ---------------------------------------------------------------------------

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

/**
 * Server Component が `usePathname` を使わずに現在パスを参照できるよう、
 * `x-pathname` を request header に乗せ直して下流へ渡す（AuthedShell 等で利用）。
 */
function withPathnameHeader(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  headers.set("x-pathname", request.nextUrl.pathname);
  return headers;
}

function nextWithPathname(request: NextRequest): NextResponse {
  return NextResponse.next({ request: { headers: withPathnameHeader(request) } });
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ルートパス: セッションの有無でリライト
  if (pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = hasValidToken(request) ? "/home" : "/landing";
    const response = NextResponse.rewrite(url, {
      request: { headers: withPathnameHeader(request) },
    });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  // パブリックページ・パブリック API → スキップ
  if (isPublicPage(pathname))
    return nextWithPathname(request);
  if (isApiRoute(pathname) && isPublicApiRoute(pathname))
    return nextWithPathname(request);

  // 認証必須ルートの判定
  const needsAuth = isApiRoute(pathname) || isAuthedPage(pathname);
  if (!needsAuth)
    return nextWithPathname(request);

  // トークン検証
  if (!hasValidToken(request)) {
    if (isApiRoute(pathname)) {
      return NextResponse.json(
        { error: { code: 401, message: "Unauthorized" } },
        { status: 401 },
      );
    }
    const signinUrl = new URL("/signin", request.url);
    signinUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(signinUrl);
  }

  return nextWithPathname(request);
}
