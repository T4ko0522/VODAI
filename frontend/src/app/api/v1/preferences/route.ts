import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { listPreferences, mapPreference } from "@v1/preferences/data/preferencesRepo";

import "server-only";

export const runtime = "nodejs";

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
