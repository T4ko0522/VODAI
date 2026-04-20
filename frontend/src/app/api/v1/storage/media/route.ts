import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { readBinaryFromMinio } from "@v1/(lib)/minio";
import { authenticateRequest, getToken, isAllowedObjectKey } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { NextResponse } from "next/server";

import "server-only";

export const runtime = "nodejs";

const MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".json": "application/json",
};

function inferContentType(objectKey: string): string {
  const ext = objectKey.slice(objectKey.lastIndexOf(".")).toLowerCase();
  return MIME_MAP[ext] ?? "application/octet-stream";
}

export async function GET(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const objectKey = request.nextUrl.searchParams.get("key");
    if (!objectKey) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "key パラメータは必須です" }),
        { requestId },
      );
    }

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

    if (!isAllowedObjectKey(objectKey, userId)) {
      return AppResponse(
        ...ErrResp.parse({ code: 403, message: "アクセスが拒否されました" }),
        { requestId, userId },
      );
    }

    const data = await readBinaryFromMinio(objectKey);
    if (!data) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "ファイルが見つかりません" }),
        { requestId, userId },
      );
    }

    const contentType = inferContentType(objectKey);

    return new NextResponse(data.buffer as ArrayBuffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(data.byteLength),
        "Cache-Control": "private, max-age=3600, immutable",
      },
    });
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
