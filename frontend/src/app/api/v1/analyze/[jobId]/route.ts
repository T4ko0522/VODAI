import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { goFetch } from "@v1/(lib)/go-bridge";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";

import "server-only";

export const runtime = "nodejs";

// Go 側 domain/job.Job は json tag が snake_case で serialize される。
type GoJob = {
  id: string
  user_id: string
  project_id: string
  type: string
  status: string
  input?: Record<string, unknown>
  error?: string | null
  error_code?: string | null
};

function buildResultPrefix(job: GoJob): string | null {
  if (job.status !== "done") {
    return null;
  }
  if (!job.user_id || !job.project_id || !job.id) {
    return null;
  }
  // job.id を含めることで、同じメディアを再分析しても過去ジョブの成果物を
  // 上書きせず、ジョブごとに参照先が一意に決まるようにする。
  return `analysis/${job.user_id}/${job.project_id}/${job.id}`;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { jobId } = await params;
    if (!jobId) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "jobId は必須です" }),
        { requestId },
      );
    }

    // --- 認証 ---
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

    // --- Go backend から job 取得 ---
    const goResponse = await goFetch(`/jobs/${encodeURIComponent(jobId)}`, {
      method: "GET",
      userId,
    });

    if (goResponse.status === 404) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    if (!goResponse.ok) {
      logger.error("[analyze] Go backend error", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "ジョブ状態の取得に失敗しました" }),
        { requestId, userId },
      );
    }

    const result = await goResponse.json() as { job?: GoJob };
    const job = result.job;
    if (!job) {
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "ジョブ状態の取得に失敗しました" }),
        { requestId, userId },
      );
    }

    // --- 所有権チェック ---
    if (job.user_id !== userId) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    if (job.type !== "analyze") {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    return AppResponse(
      {
        job_id: job.id,
        status: job.status,
        type: job.type,
        error: job.error ?? null,
        error_code: job.error_code ?? null,
        result_prefix: buildResultPrefix(job),
      },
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
