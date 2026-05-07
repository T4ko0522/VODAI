import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { goFetch } from "@v1/(lib)/go-bridge";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";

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
 * 会話の hard delete プロキシ。Go 側で Storage オブジェクトを先に削除し、
 * その後 conversations 行を CASCADE で消す（chat_messages も自動削除）。
 * 失敗時は孤児を残さないよう reaper と同じ削除パスを共有している。
 */
export async function DELETE(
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
      `/conversations/${encodeURIComponent(id)}?user_id=${encodeURIComponent(userId)}`,
      { method: "DELETE" },
    );

    if (goResponse.status === 404) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "会話が見つかりません" }),
        { requestId, userId },
      );
    }
    if (goResponse.status === 204) {
      return new Response(null, { status: 204 });
    }
    if (!goResponse.ok) {
      logger.error("[conversations] delete failed", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "会話の削除に失敗しました" }),
        { requestId, userId },
      );
    }
    return new Response(null, { status: 204 });
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
