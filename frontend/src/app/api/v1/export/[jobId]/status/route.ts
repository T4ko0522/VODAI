import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { getMinioSignedUrl } from "@v1/(lib)/minio";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { goFetch } from "../../(lib)/go-bridge";
import { getRenderOutput } from "../../(lib)/output-repo";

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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { jobId } = await params;

    // --- 1. 認証 ---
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

    // --- 2. Go backend からジョブ取得 ---
    const goResponse = await goFetch(`/jobs/${jobId}`, { method: "GET" });

    if (!goResponse.ok) {
      if (goResponse.status === 404) {
        return AppResponse(
          ...ErrResp.parse({ code: 404, message: "Job not found" }),
          { requestId, userId },
        );
      }
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "ジョブ情報の取得に失敗しました" }),
        { requestId, userId },
      );
    }

    const result = await goResponse.json() as {
      job?: {
        id?: string
        status?: string
        error?: string | null
        error_code?: string | null
        user_id?: string
      }
    };

    const job = result.job;
    if (!job) {
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "ジョブ情報の形式が不正です" }),
        { requestId, userId },
      );
    }

    // --- 3. 所有者確認 ---
    if (job.user_id !== userId) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    // --- 4. done の場合はダウンロード URL を付与 ---
    let outputUrl: string | null = null;
    if (job.status === "done") {
      const output = await getRenderOutput(jobId);
      if (output) {
        outputUrl = await getMinioSignedUrl({
          objectKey: output.object_key,
          method: "GET",
          expiresIn: 3600,
        });
      }
    }

    // --- 5. レスポンス ---
    return AppResponse(
      {
        job_id: jobId,
        status: job.status,
        error: job.error ?? null,
        error_code: job.error_code ?? null,
        output_url: outputUrl,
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
