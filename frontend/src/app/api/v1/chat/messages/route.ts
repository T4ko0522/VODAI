import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { ChatMessageRequestSchema, ChatMessageResponseSchema } from "./schema";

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

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    // --- 1. 認証 ---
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

    // --- 2. リクエストボディ検証 ---
    const body = await request.json().catch(() => null);
    if (!body) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JSON が不正です" }),
        { requestId, userId },
      );
    }

    const parsed = ChatMessageRequestSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.flatten();
      const message = first.formErrors[0] ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    // --- 3. Go backend に転送 ---
    const goPayload = {
      user_id: userId,
      project_id: parsed.data.project_id,
      user_message: parsed.data.user_message,
      workspace: parsed.data.workspace,
    };

    const goResponse = await fetch(`${GO_BACKEND_URL}/chat/messages`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${GO_SERVICE_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(goPayload),
      signal: AbortSignal.timeout(600_000),
    });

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

    // --- 4. レスポンス ---
    return AppResponse(validated.data, undefined, { requestId, userId });
  }
  catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      return AppResponse(
        ...ErrResp.parse({ code: 504, message: "LLM応答がタイムアウトしました" }),
        { requestId: request.headers.get("x-request-id") ?? "" },
      );
    }
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
