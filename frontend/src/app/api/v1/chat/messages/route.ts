import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { goFetch } from "@v1/(lib)/go-bridge";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { ChatMessageRequestSchema, ChatMessageResponseSchema } from "./schema";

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
 * チャット送信プロキシ（非同期）。
 *
 * チャット理解 LLM は Go worker が処理するため、ここでは Go API に
 * 転送して即座に {conversation_id, user_message_id, assistant_message_id, job_id}
 * を返す。フロントは assistant_message_id に対して SSE を貼り、生成完了を
 * 受け取る。リロード耐性は SSE が「completed なら Storage から一発返却」、
 * 「進行中なら Pub/Sub 購読」を判定することで成立する。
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

    const parsed = ChatMessageRequestSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.flatten().formErrors[0] ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const goResponse = await goFetch("/chat/messages", {
      method: "POST",
      body: {
        user_id: userId,
        project_id: parsed.data.project_id,
        conversation_id: parsed.data.conversation_id,
        user_message: parsed.data.user_message,
        workspace: parsed.data.workspace,
      },
      timeoutMs: 30_000,
    });

    if (goResponse.status === 404) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "会話が見つかりません" }),
        { requestId, userId },
      );
    }
    if (goResponse.status === 403) {
      return AppResponse(
        ...ErrResp.parse({ code: 403, message: "会話への権限がありません" }),
        { requestId, userId },
      );
    }
    if (!goResponse.ok) {
      logger.error("[chat] Go backend error", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "チャット処理に失敗しました" }),
        { requestId, userId },
      );
    }

    const result: unknown = await goResponse.json();
    const validated = ChatMessageResponseSchema.safeParse(result);
    if (!validated.success) {
      logger.error("[chat] Go backend response validation failed", {
        requestId,
        userId,
        errors: validated.error.flatten(),
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "チャット応答の形式が不正です" }),
        { requestId, userId },
      );
    }

    return AppResponse(validated.data, undefined, { requestId, userId });
  }
  catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return AppResponse(
        ...ErrResp.parse({ code: 504, message: "チャット enqueue がタイムアウトしました" }),
        { requestId: request.headers.get("x-request-id") ?? "" },
      );
    }
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
