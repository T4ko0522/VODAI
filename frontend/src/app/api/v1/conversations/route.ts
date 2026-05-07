import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { goFetch } from "@v1/(lib)/go-bridge";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  CreateConversationRequestSchema,
  CreateConversationResponseSchema,
  ListConversationsResponseSchema,
} from "./schema";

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

type AuthResult
  = | { ok: true, userId: string }
    | { ok: false, code: 401, message: string };

async function authenticate(request: NextRequest): Promise<AuthResult> {
  const token = getToken(request);
  if (!token) {
    return { ok: false, code: 401, message: "Unauthorized" };
  }
  try {
    const { user } = await verifyBearer(token);
    return { ok: true, userId: user.id };
  }
  catch {
    return { ok: false, code: 401, message: "Unauthorized" };
  }
}

/**
 * 会話作成プロキシ。Supabase JWT を検証して user_id を抽出し、
 * service token で Go API に転送する。所有権は Go 側 + RLS の双方で
 * 担保される（Go は user_id 引数で明示フィルタする）。
 */
export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const auth = await authenticate(request);
    if (!auth.ok) {
      return AppResponse(
        ...ErrResp.parse({ code: auth.code, message: auth.message }),
        { requestId },
      );
    }
    const { userId } = auth;

    const body = await request.json().catch(() => null);
    if (!body) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JSON が不正です" }),
        { requestId, userId },
      );
    }

    const parsed = CreateConversationRequestSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.flatten().formErrors[0] ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const goResponse = await goFetch("/conversations", {
      method: "POST",
      body: {
        user_id: userId,
        project_id: parsed.data.project_id,
        title: parsed.data.title,
      },
    });

    if (!goResponse.ok) {
      logger.error("[conversations] create failed", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "会話の作成に失敗しました" }),
        { requestId, userId },
      );
    }

    const result: unknown = await goResponse.json();
    const validated = CreateConversationResponseSchema.safeParse(result);
    if (!validated.success) {
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "会話レスポンスの形式が不正です" }),
        { requestId, userId },
      );
    }
    return AppResponse(validated.data, { status: 201 }, { requestId, userId });
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}

/**
 * 会話一覧プロキシ。`?project_id=...&limit=...` を Go API へ転送する。
 */
export async function GET(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const auth = await authenticate(request);
    if (!auth.ok) {
      return AppResponse(
        ...ErrResp.parse({ code: auth.code, message: auth.message }),
        { requestId },
      );
    }
    const { userId } = auth;

    const projectId = request.nextUrl.searchParams.get("project_id");
    if (!projectId) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "project_id が必要です" }),
        { requestId, userId },
      );
    }

    const params = new URLSearchParams({
      user_id: userId,
      project_id: projectId,
    });
    const limit = request.nextUrl.searchParams.get("limit");
    if (limit) {
      params.set("limit", limit);
    }

    const goResponse = await goFetch(`/conversations?${params.toString()}`, {
      method: "GET",
    });

    if (!goResponse.ok) {
      logger.error("[conversations] list failed", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "会話一覧の取得に失敗しました" }),
        { requestId, userId },
      );
    }

    const result: unknown = await goResponse.json();
    const validated = ListConversationsResponseSchema.safeParse(result);
    if (!validated.success) {
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "会話一覧の形式が不正です" }),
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
