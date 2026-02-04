import type { NextRequest } from "next/server";

import { apiLogger } from "@v1/(lib)/apiLogger";
import { clearAuthCookie } from "@v1/(lib)/authCookie";

import "server-only";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);

  const response = AppResponse({ ok: true });
  clearAuthCookie(response);
  return response;
}
