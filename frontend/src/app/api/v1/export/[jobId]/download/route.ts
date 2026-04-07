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

    // --- ジョブの所有者確認 ---
    const goResponse = await goFetch(`/jobs/${jobId}`, { method: "GET" });
    if (!goResponse.ok) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    const result = await goResponse.json() as {
      job?: { status?: string, user_id?: string }
    };
    if (result.job?.user_id !== userId) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Job not found" }),
        { requestId, userId },
      );
    }

    if (result.job?.status !== "done") {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "エクスポートがまだ完了していません" }),
        { requestId, userId },
      );
    }

    // --- render_outputs から署名 URL 生成 ---
    const output = await getRenderOutput(jobId);
    if (!output) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "出力ファイルが見つかりません" }),
        { requestId, userId },
      );
    }

    const downloadUrl = await getMinioSignedUrl({
      objectKey: output.object_key,
      method: "GET",
      expiresIn: 3600,
    });

    if (!downloadUrl) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "ダウンロード URL の生成に失敗しました" }),
        { requestId, userId },
      );
    }

    return AppResponse(
      { download_url: downloadUrl },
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
