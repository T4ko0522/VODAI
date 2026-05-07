import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";

import "server-only";

export const runtime = "nodejs";

const GO_BACKEND_URL = process.env.GO_BACKEND_URL ?? "http://localhost:8081";
const GO_SERVICE_TOKEN = process.env.GO_SERVICE_TOKEN ?? "";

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
 * 進行中の assistant メッセージに対する SSE プロキシ。
 *
 * Supabase JWT を検証して user_id を抽出した上で、Go の SSE エンドポイント
 * `/chat/messages/{id}/stream?user_id=...` に service token で接続し、
 * 受信したストリームをそのままクライアントへ流す。`AbortSignal.timeout` は
 * 使わない（SSE は長期接続が前提）。クライアントが切断したら
 * `request.signal` 経由で上流接続もキャンセルする。
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ messageId: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { messageId } = await params;
    if (!messageId) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "messageId は必須です" }),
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

    const upstreamUrl
      = `${GO_BACKEND_URL}/chat/messages/${encodeURIComponent(messageId)}/stream`
        + `?user_id=${encodeURIComponent(userId)}`;

    const upstream = await fetch(upstreamUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${GO_SERVICE_TOKEN}`,
        Accept: "text/event-stream",
      },
      // クライアントが切断したら上流もキャンセルする。AbortSignal.timeout は
      // SSE では使わない（長期接続を切るため）。
      signal: request.signal,
    });

    if (upstream.status === 404) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "メッセージが見つかりません" }),
        { requestId, userId },
      );
    }
    if (upstream.status === 409) {
      return AppResponse(
        ...ErrResp.parse({ code: 409, message: "assistant メッセージのみストリームできます" }),
        { requestId, userId },
      );
    }
    if (!upstream.ok || upstream.body === null) {
      logger.error("[chat-stream] upstream error", {
        status: upstream.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "SSE プロキシに失敗しました" }),
        { requestId, userId },
      );
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  }
  catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      // クライアント切断 — 正常終了
      return new Response(null, { status: 204 });
    }
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
