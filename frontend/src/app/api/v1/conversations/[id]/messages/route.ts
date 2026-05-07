import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { goFetch } from "@v1/(lib)/go-bridge";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { ListMessagesResponseSchema } from "../../schema";

import "server-only";

export const runtime = "nodejs";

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

/**
 * 会話メッセージ一覧プロキシ。
 *
 * Go 側が完了済みメッセージは Storage から content を埋めて返すので、
 * フロントは Storage に直接アクセスしない（API プロキシ方針）。
 * 進行中 (status=pending|streaming) のメッセージは content 空欄で
 * 返るので、フロントが SSE エンドポイントに切り替えて待ち受ける。
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { id } = await params;
    if (!id) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "id は必須です" }),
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
      const { user } = await verifyBearer(token);
      userId = user.id;
    }
    catch {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

    const goResponse = await goFetch(
      `/conversations/${encodeURIComponent(id)}/messages?user_id=${encodeURIComponent(userId)}`,
      { method: "GET", timeoutMs: 30_000 },
    );

    if (goResponse.status === 404) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "会話が見つかりません" }),
        { requestId, userId },
      );
    }
    if (!goResponse.ok) {
      logger.error("[conversations] list messages failed", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "メッセージ一覧の取得に失敗しました" }),
        { requestId, userId },
      );
    }

    const result: unknown = await goResponse.json();
    const validated = ListMessagesResponseSchema.safeParse(result);
    if (!validated.success) {
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "メッセージ形式が不正です" }),
        { requestId, userId },
      );
    }
    return AppResponse(validated.data, undefined, { requestId, userId });
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
