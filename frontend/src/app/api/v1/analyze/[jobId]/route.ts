import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { goFetch } from "../(lib)/go-bridge";

import "server-only";

export const runtime = "nodejs";

type GoJob = {
  ID: string
  UserID: string
  ProjectID: string
  Type: string
  Status: string
  Input?: { asset_id?: string } & Record<string, unknown>
  Error?: string | null
  ErrorCode?: string | null
};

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

function buildResultPrefix(job: GoJob): string | null {
  if (job.Status !== "done") {
    return null;
  }
  const assetId = typeof job.Input?.asset_id === "string" ? job.Input.asset_id : null;
  if (!job.UserID || !job.ProjectID || !assetId || !job.ID) {
    return null;
  }
  // job.ID を含めることで、同じ asset を再分析しても過去ジョブの成果物を
  // 上書きせず、ジョブごとに参照先が一意に決まるようにする。
  return `analysis/${job.UserID}/${job.ProjectID}/${assetId}/${job.ID}`;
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
    if (job.UserID !== userId) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    if (job.Type !== "analyze") {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    return AppResponse(
      {
        job_id: job.ID,
        status: job.Status,
        type: job.Type,
        error: job.Error ?? null,
        error_code: job.ErrorCode ?? null,
        result_prefix: buildResultPrefix(job),
      },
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
