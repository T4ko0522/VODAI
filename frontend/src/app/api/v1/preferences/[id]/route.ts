import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  mapPreference,
  softDeletePreference,
  updatePreference,
} from "@v1/preferences/data/preferencesRepo";
import { PatchPreferenceRequestSchema } from "@v1/preferences/schema";
import { NextResponse } from "next/server";
import z from "zod";

import "server-only";

export const runtime = "nodejs";

const PreferenceIdSchema = z.string().uuid("id が不正です");

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  let userId: string | undefined;
  let resolvedId: string | undefined;

  try {
    const { id } = await params;
    resolvedId = id;

    const idParsed = PreferenceIdSchema.safeParse(id);
    if (!idParsed.success) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: idParsed.error.flatten().formErrors[0] ?? "id が不正です" }),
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

    const parsed = PatchPreferenceRequestSchema.safeParse(body);
    if (!parsed.success) {
      const fieldErrors = parsed.error.flatten().fieldErrors;
      const message
        = fieldErrors.weight?.[0]
          ?? fieldErrors.title?.[0]
          ?? fieldErrors.content?.[0]
          ?? fieldErrors.tags?.[0]
          ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const payload = parsed.data;
    if (Object.keys(payload).length === 0) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "更新する項目がありません" }),
        { requestId, userId },
      );
    }

    const updated = await updatePreference(id, userId, payload);
    if (!updated) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Not Found" }),
        { requestId, userId, action: "preferences.patch", id },
      );
    }

    const item = mapPreference(updated);

    return AppResponse(
      { item },
      undefined,
      { requestId, userId, action: "preferences.patch", id },
    );
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      {
        requestId,
        userId,
        action: "preferences.patch",
        id: resolvedId,
        error: error instanceof Error ? { name: error.name, message: error.message } : { value: String(error) },
      },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { AppResponse, log } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
  let userId: string | undefined;
  let resolvedId: string | undefined;

  try {
    const { id } = await params;
    resolvedId = id;

    const idParsed = PreferenceIdSchema.safeParse(id);
    if (!idParsed.success) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: idParsed.error.flatten().formErrors[0] ?? "id が不正です" }),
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

    const deleted = await softDeletePreference(id, userId);
    if (!deleted) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Not Found" }),
        { requestId, userId, action: "preferences.delete", id },
      );
    }

    return log(
      new NextResponse(null, { status: 204 }),
      { requestId, userId, action: "preferences.delete", id },
    );
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      {
        requestId,
        userId,
        action: "preferences.delete",
        id: resolvedId,
        error: error instanceof Error ? { name: error.name, message: error.message } : { value: String(error) },
      },
    );
  }
}
