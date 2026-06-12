import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  countActivePreferences,
  createPreference,
  listPreferences,
  mapPreference,
} from "@v1/preferences/data/preferencesRepo";
import { CreatePreferenceRequestSchema } from "@v1/preferences/schema";

import "server-only";

export const runtime = "nodejs";

// 設計書 §10: active 嗜好は 1 ユーザー最大 200 件
const MAX_ACTIVE_PREFERENCES = 200;

export async function GET(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  let userId: string | undefined;

  try {
    const token = getToken(request);
    if (!token) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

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

    const rows = await listPreferences(userId);
    const now = new Date();
    const items = rows.map(row => mapPreference(row, now));

    return AppResponse(
      { items },
      undefined,
      { requestId, userId, action: "preferences.list", count: items.length },
    );
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      {
        requestId,
        userId,
        action: "preferences.list",
        error: error instanceof Error ? { name: error.name, message: error.message } : { value: String(error) },
      },
    );
  }
}

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  let userId: string | undefined;

  try {
    const token = getToken(request);
    if (!token) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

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

    const parsed = CreatePreferenceRequestSchema.safeParse(body);
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors;
      const message
        = fieldErrors.title?.[0]
          ?? fieldErrors.content?.[0]
          ?? fieldErrors.tags?.[0]
          ?? fieldErrors.weight?.[0]
          ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const activeCount = await countActivePreferences(userId);
    if (activeCount >= MAX_ACTIVE_PREFERENCES) {
      return AppResponse(
        ...ErrResp.parse({ code: 409, message: `嗜好の上限 (${MAX_ACTIVE_PREFERENCES} 件) に達しています` }),
        { requestId, userId, action: "preferences.create" },
      );
    }

    const created = await createPreference(userId, parsed.data);
    const item = mapPreference(created);

    return AppResponse(
      { item },
      { status: 201 },
      { requestId, userId, action: "preferences.create", id: item.id },
    );
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      {
        requestId,
        userId,
        action: "preferences.create",
        error: error instanceof Error ? { name: error.name, message: error.message } : { value: String(error) },
      },
    );
  }
}
