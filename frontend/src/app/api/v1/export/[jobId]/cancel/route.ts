import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { goFetch } from "@v1/(lib)/go-bridge";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { z } from "zod";

import "server-only";

export const runtime = "nodejs";

const JobIdSchema = z.string().uuid();

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { jobId } = await params;
    if (!JobIdSchema.safeParse(jobId).success) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "jobId は UUID 形式で指定してください" }),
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

    const goResponse = await goFetch(`/jobs/${jobId}/cancel`, {
      method: "POST",
      userId,
    });

    if (!goResponse.ok) {
      const status = goResponse.status === 404 ? 404 : 502;
      const message = status === 404 ? "Job not found" : "キャンセルに失敗しました";
      if (status !== 404) {
        logger.error("[export cancel] Go backend error", {
          status: goResponse.status,
          jobId,
          requestId,
          userId,
        });
      }
      return AppResponse(
        ...ErrResp.parse({ code: status, message }),
        { requestId, userId },
      );
    }

    const result = await goResponse.json() as { job?: { id?: string, status?: string } };
    return AppResponse(
      { job_id: jobId, status: result.job?.status ?? "cancel_requested" },
      undefined,
      { requestId, userId },
    );
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      { error },
    );
  }
}
