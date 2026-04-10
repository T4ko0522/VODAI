import { type NextRequest, NextResponse } from "next/server";

const AUTH_COOKIE = "vodai_at";

/**
 * 認証不要なパス。これ以外の /api/v1/* と /(authed)/* は認証必須。
 */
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

const PUBLIC_PAGE_PATHS = [
  "/",
  "/signin",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify",
];

function isPublicApiRoute(pathname: string): boolean {
  return PUBLIC_API_PREFIXES.some(prefix => pathname.startsWith(prefix));
}

function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGE_PATHS.includes(pathname);
}

function isApiRoute(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

function isStaticAsset(pathname: string): boolean {
  return pathname.startsWith("/_next/")
    || pathname.startsWith("/favicon")
    || pathname.includes(".");
}

/**
 * JWT の有効期限を簡易チェック（Edge Runtime 互換）。
 * 署名検証は行わない — 各 route handler の verifyBearer() が担当する。
 * ここでは「トークンが存在し、期限切れでない」ことだけを確認して
 * 早期に 401 / リダイレクトを返す。
 */
function isTokenExpired(token: string): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return true;
    const payload = JSON.parse(atob(parts[1]));
    if (typeof payload.exp !== "number") return true;
    return payload.exp * 1000 < Date.now();
  }
  catch {
    return true;
  }
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 静的アセット・public ページはスキップ
  if (isStaticAsset(pathname) || isPublicPage(pathname)) {
    return NextResponse.next();
  }

  // 認証不要 API はスキップ
  if (isApiRoute(pathname) && isPublicApiRoute(pathname)) {
    return NextResponse.next();
  }

  // 保護対象: /api/v1/* (認証必要) または /(authed)/* ページ
  const needsAuth = isApiRoute(pathname) || pathname.startsWith("/editor") || pathname.startsWith("/dashboard") || pathname.startsWith("/settings") || pathname.startsWith("/billing");
  if (!needsAuth) {
    return NextResponse.next();
  }

  const token = request.cookies.get(AUTH_COOKIE)?.value;

  if (!token || isTokenExpired(token)) {
    if (isApiRoute(pathname)) {
      return NextResponse.json(
        { error: { code: 401, message: "Unauthorized" } },
        { status: 401 },
      );
    }
    // ページアクセスはサインインにリダイレクト
    const signinUrl = new URL("/signin", request.url);
    signinUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(signinUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // 静的ファイルと _next を除外
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
