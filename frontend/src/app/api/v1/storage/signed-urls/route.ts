import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { getMinioSignedUrl } from "@v1/(lib)/minio";
import { authenticateRequest, getToken, isAllowedObjectKey } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { BatchSignedUrlRequestSchema } from "@v1/storage/schema";

import "server-only";

export const runtime = "nodejs";

const DEFAULT_EXPIRES_IN = 900;

/**
 * 複数 object_key を一括で署名付き URL に解決する。
 *
 * 主な用途は timeline-data.ts に保存された MediaItem (objectKey 持ち) を
 * hydration 直後に fresh signed URL に解決すること。N 個ごとに /signed-url を
 * 連打せず 1 往復で済ませる。
 *
 * 1 件でも所有権違反 (isAllowedObjectKey=false) や署名生成失敗があったとき、
 * その要素は url=null で返し、ほかの要素は通常通り URL を返す。
 * 呼び出し側 (editor) は null をスキップする責務を持つ。
 */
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

    const parsed = BatchSignedUrlRequestSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.flatten().fieldErrors;
      const message
        = first.object_keys?.[0]
          ?? first.expires_in?.[0]
          ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const payload = parsed.data;
    const expiresIn = payload.expires_in ?? DEFAULT_EXPIRES_IN;

    const items = await Promise.all(
      payload.object_keys.map(async (objectKey) => {
        if (!isAllowedObjectKey(objectKey, userId)) {
          return { object_key: objectKey, url: null };
        }
        const url = await getMinioSignedUrl({
          objectKey,
          method: "GET",
          expiresIn,
        });
        return { object_key: objectKey, url: url ?? null };
      }),
    );

    return AppResponse(
      { items, expires_in: expiresIn },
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
