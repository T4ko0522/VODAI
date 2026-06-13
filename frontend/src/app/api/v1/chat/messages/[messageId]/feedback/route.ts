import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { goFetch } from "@v1/(lib)/go-bridge";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { ChatFeedbackRequestSchema, ChatFeedbackResponseSchema } from "./schema";

import "server-only";

export const runtime = "nodejs";

/**
 * assistant メッセージ単位の採用/却下フィードバック proxy。
 *
 * Next.js 側は認証・入力検証・camelCase から snake_case への薄い変換のみを担い、
 * 採否に伴う状態遷移や嗜好 weight 更新は Go API に委譲する。
 */
export async function POST(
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

    const body = await request.json().catch(() => null);
    if (!body) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JSON が不正です" }),
        { requestId, userId },
      );
    }

    const parsed = ChatFeedbackRequestSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.flatten().formErrors[0] ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const goResponse = await goFetch(
      `/chat/messages/${encodeURIComponent(messageId)}/feedback`,
      {
        method: "POST",
        body: {
          user_id: userId,
          decision: parsed.data.decision,
          applied_paths: parsed.data.appliedPaths,
          workspace_manifest_key: parsed.data.workspaceManifestKey,
        },
        timeoutMs: 30_000,
      },
    );

    if (goResponse.status === 404) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "メッセージが見つかりません" }),
        { requestId, userId },
      );
    }
    if (goResponse.status === 400) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "入力が不正です" }),
        { requestId, userId },
      );
    }
    if (goResponse.status === 401) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId, userId },
      );
    }
    if (!goResponse.ok) {
      logger.error("[chat-feedback] Go backend error", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "フィードバック処理に失敗しました" }),
        { requestId, userId },
      );
    }

    const result: unknown = await goResponse.json();
    const validated = ChatFeedbackResponseSchema.safeParse(result);
    if (!validated.success) {
      logger.error("[chat-feedback] Go backend response validation failed", {
        requestId,
        userId,
        errors: validated.error.flatten(),
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "フィードバック応答の形式が不正です" }),
        { requestId, userId },
      );
    }

    return AppResponse(validated.data, undefined, { requestId, userId });
  }
  catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return AppResponse(
        ...ErrResp.parse({ code: 504, message: "フィードバック処理がタイムアウトしました" }),
        { requestId: request.headers.get("x-request-id") ?? "" },
      );
    }
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      { error },
    );
  }
}
