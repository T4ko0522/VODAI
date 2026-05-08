import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { goFetch } from "@v1/(lib)/go-bridge";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";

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

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { jobId } = await params;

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

    const goResponse = await goFetch(`/jobs/${jobId}/retry`, {
      method: "POST",
      userId,
    });

    if (!goResponse.ok) {
      // Go backend returns business errors (retry-not-allowed /
      // retry-limit-exceeded) as 400 with a fixed `error_code`. Pass it
      // through so the UI can branch on it instead of collapsing into 502.
      if (goResponse.status === 400) {
        const goBody = await goResponse.json().catch(() => null) as
          | { error?: string, error_code?: string }
          | null;
        const [errBody, errInit] = ErrResp.parse({
          code: 400,
          message: goBody?.error ?? "リトライできません",
        });
        return AppResponse(
          { ...errBody, error_code: goBody?.error_code },
          errInit,
          { requestId, userId },
        );
      }
      const status = goResponse.status === 404 ? 404 : 502;
      const message = status === 404 ? "Job not found" : "リトライに失敗しました";
      return AppResponse(
        ...ErrResp.parse({ code: status, message }),
        { requestId, userId },
      );
    }

    const result = await goResponse.json() as { job?: { id?: string, status?: string } };
    return AppResponse(
      { job_id: jobId, status: result.job?.status ?? "queued" },
      undefined,
      { requestId, userId },
    );
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      error,
    );
  }
}
