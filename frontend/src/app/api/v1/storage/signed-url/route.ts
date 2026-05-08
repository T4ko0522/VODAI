import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { getMinioSignedUrl } from "@v1/(lib)/minio";
import { authenticateRequest, getToken, isAllowedObjectKey } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { SignedUrlRequestSchema } from "@v1/storage/schema";

import "server-only";

export const runtime = "nodejs";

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
      userId = await authenticateRequest(token);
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
      { error },
    );
  }
}
