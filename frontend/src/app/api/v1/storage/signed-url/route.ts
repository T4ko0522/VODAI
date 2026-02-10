import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { getMinioSignedUrl } from "@v1/(lib)/minio";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { SignedUrlRequestSchema } from "@v1/storage/schema";

import "server-only";

export const runtime = "nodejs";

const ALLOWED_PREFIXES = new Set([
  "raw",
  "proxy",
  "audio",
  "renders",
  "artifacts",
  "thumbnails",
]);

function getToken(request: NextRequest) {
  const authorization = request.headers.get("Authorization");
  if (authorization) {
    const [type, token] = authorization.replace(/ +/g, " ").split(" ");
    if (type === "Bearer" && token) {
      return token;
    }
  }
  return request.cookies.get(AUTH_ACCESS_TOKEN_COOKIE)?.value ?? null;
}

function isSafeObjectKey(objectKey: string) {
  if (objectKey.startsWith("/")) {
    return false;
  }
  if (objectKey.includes("..")) {
    return false;
  }
  return true;
}

function isAllowedObjectKey(objectKey: string, userId: string) {
  if (!isSafeObjectKey(objectKey)) {
    return false;
  }
  const segments = objectKey.split("/").filter(Boolean);
  if (segments.length < 2) {
    return false;
  }
  const [prefix, ownerId] = segments;
  if (!ALLOWED_PREFIXES.has(prefix)) {
    return false;
  }
  return ownerId === userId;
}

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const token = getToken(request);
    if (!token) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

    let userId: string;
    try {
      const { user } = await verifyBearer(token);
      userId = user.id;
    }
    catch {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JSON が不正です" }),
        { requestId, userId },
      );
    }

    const parsed = SignedUrlRequestSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.flatten().fieldErrors;
      const message
        = first.object_key?.[0]
          ?? first.method?.[0]
          ?? first.expires_in?.[0]
          ?? first.content_type?.[0]
          ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const payload = parsed.data;
    if (!isAllowedObjectKey(payload.object_key, userId)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "object_key が不正です" }),
        { requestId, userId },
      );
    }

    const expiresIn = payload.expires_in ?? 900;
    const url = await getMinioSignedUrl({
      objectKey: payload.object_key,
      method: payload.method,
      expiresIn,
      contentType: payload.content_type,
    });

    if (!url) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "署名URLの生成に失敗しました" }),
        { requestId, userId },
      );
    }

    return AppResponse(
      {
        object_key: payload.object_key,
        method: payload.method,
        expires_in: expiresIn,
        url,
      },
      undefined,
      { requestId, userId },
    );
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
