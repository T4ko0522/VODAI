import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { readTextFromMinio } from "@v1/(lib)/minio";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { NextResponse } from "next/server";
import { goFetch } from "../../../(lib)/go-bridge";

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

type GoJob = {
  ID: string
  UserID: string
  ProjectID: string
  Type: string
  Status: string
  Input?: { asset_id?: string } & Record<string, unknown>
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string, kind: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { jobId, kind } = await params;

    if (!ALLOWED_KINDS.has(kind)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "invalid kind" }),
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

    // --- Go backend から job 取得して所有権を検証 ---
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
    if (!job || job.UserID !== userId || job.Type !== "analyze") {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    if (job.Status !== "done") {
      return AppResponse(
        ...ErrResp.parse({ code: 409, message: "分析がまだ完了していません" }),
        { requestId, userId },
      );
    }

    const assetId = typeof job.Input?.asset_id === "string" ? job.Input.asset_id : null;
    if (!assetId || !job.ID) {
      logger.error("[analyze/result] job has no asset_id or id", { jobId, requestId, userId });
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "ジョブ定義が不正です" }),
        { requestId, userId },
      );
    }

    // --- MinIO から該当 JSON を取得 ---
    // Python Worker は analysis/{userId}/{projectId}/{assetId}/{jobId}/{kind}.json に保存する
    const objectKey = `analysis/${job.UserID}/${job.ProjectID}/${assetId}/${job.ID}/${kind}.json`;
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
      error,
    );
  }
}
