import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

export const config = {
  matcher: ["/"],
};

export function proxy(request: NextRequest) {
  const hasSession = Boolean(request.cookies.get("vodai_at")?.value);

  const url = request.nextUrl.clone();
  url.pathname = hasSession ? "/home" : "/landing";

  const response = NextResponse.rewrite(url);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
