import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { goFetch } from "@v1/(lib)/go-bridge";
import { readTextFromMinio } from "@v1/(lib)/minio";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { NextResponse } from "next/server";

import "server-only";

export const runtime = "nodejs";

const ALLOWED_KINDS = new Set([
  "highlights",
  "transcript",
  "emotion",
  "shots",
  "silence",
  "events",
  "pattern",
  "meta",
]);

// Go 側 domain/job.Job は json tag が snake_case で serialize される。
type GoJob = {
  id: string
  user_id: string
  project_id: string
  type: string
  status: string
  input?: Record<string, unknown>
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string, kind: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { jobId, kind } = await params;

    // --- 認証（先に行うことで「未認証 → 400 で kind の存在/不在が漏れる」を防ぐ） ---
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

    if (!ALLOWED_KINDS.has(kind)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "invalid kind" }),
        { requestId, userId },
      );
    }

    // --- Go backend から job 取得して所有権を検証 ---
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
      logger.error("[analyze/result] Go backend error", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "ジョブの取得に失敗しました" }),
        { requestId, userId },
      );
    }

    const { job } = await goResponse.json() as { job?: GoJob };
    if (!job || job.user_id !== userId || job.type !== "analyze") {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    if (job.status !== "done") {
      return AppResponse(
        ...ErrResp.parse({ code: 409, message: "分析がまだ完了していません" }),
        { requestId, userId },
      );
    }

    if (!job.id) {
      logger.error("[analyze/result] job has no id", { jobId, requestId, userId });
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "ジョブ定義が不正です" }),
        { requestId, userId },
      );
    }

    // --- MinIO から該当 JSON を取得 ---
    // Python Worker は analysis/{userId}/{projectId}/{jobId}/{kind}.json に保存する
    const objectKey = `analysis/${job.user_id}/${job.project_id}/${job.id}/${kind}.json`;
    const raw = await readTextFromMinio(objectKey);
    if (raw === null) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "分析結果が見つかりません" }),
        { requestId, userId },
      );
    }

    return new NextResponse(raw, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "private, max-age=300",
      },
    });
  }
  catch (error) {
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      { error },
    );
  }
}
