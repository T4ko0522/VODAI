import type { NextRequest } from "next/server";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";

import "server-only";

const ALLOWED_PREFIXES = new Set([
  "raw",
  "proxy",
  "audio",
  "renders",
  "artifacts",
  "thumbnails",
  "analysis",
]);

export function getToken(request: NextRequest): string | null {
  const authorization = request.headers.get("Authorization");
  if (authorization) {
    const [type, token] = authorization.replace(/ +/g, " ").split(" ");
    if (type === "Bearer" && token) {
      return token;
    }
  }
  return request.cookies.get(AUTH_ACCESS_TOKEN_COOKIE)?.value ?? null;
}

export function isAllowedObjectKey(objectKey: string, userId: string): boolean {
  if (objectKey.startsWith("/") || objectKey.includes("..")) {
    return false;
  }
  const segments = objectKey.split("/").filter(Boolean);
  const [prefix, ownerId] = segments;
  if (!prefix || !ownerId) {
    return false;
  }
  if (!ALLOWED_PREFIXES.has(prefix)) {
    return false;
  }
  return ownerId === userId;
}

export async function authenticateRequest(token: string): Promise<string> {
  const { user } = await verifyBearer(token);
  return user.id;
}
