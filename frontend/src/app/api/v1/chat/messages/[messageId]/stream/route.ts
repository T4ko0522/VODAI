import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { goFetch } from "@v1/(lib)/go-bridge";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";

import "server-only";

export const runtime = "nodejs";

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

    const upstreamPath
      = `/chat/messages/${encodeURIComponent(messageId)}/stream`;

    // クライアントが切断したら上流もキャンセルする。AbortSignal.timeout は
    // SSE では使わない（長期接続を切るため）。
    // user_id は X-Vodai-User-Id ヘッダ (userId オプション) で Go に渡す。
    const upstream = await goFetch(upstreamPath, {
      method: "GET",
      userId,
      headers: { Accept: "text/event-stream" },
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
    if (upstream.status === 429) {
      // Go の SSE limiter が上限超過時に返す 429 をそのまま透過する。
      // Retry-After があればクライアントの再試行制御のため転送する。
      const [errBody, errInit] = ErrResp.parse({
        code: 429,
        message: "リクエストが多すぎます",
      });
      const retryAfter = upstream.headers.get("Retry-After");
      const init: ResponseInit = retryAfter !== null
        ? { ...errInit, headers: { "Retry-After": retryAfter } }
        : errInit;
      return AppResponse(errBody, init, { requestId, userId });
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
      { error },
    );
  }
}
