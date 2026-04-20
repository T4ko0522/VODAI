import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { getProjectById } from "@v1/projects/data/projectsRepo";
import { getOwnedAsset } from "./(lib)/assetRepo";
import { goFetch } from "./(lib)/go-bridge";
import { AnalyzeRequestSchema } from "./schema";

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

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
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

    // --- 2. リクエストボディ検証 ---
    const body = await request.json().catch(() => null);
    if (!body) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JSON が不正です" }),
        { requestId, userId },
      );
    }

    const parsed = AnalyzeRequestSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.flatten().formErrors[0] ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const { project_id: projectId, asset_id: assetId } = parsed.data;

    // --- 3. プロジェクト所有確認 ---
    const project = await getProjectById(userId, projectId);
    if (!project) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Project not found" }),
        { requestId, userId },
      );
    }

    // --- 4. アセット所有確認 & file_key 取得 ---
    const asset = await getOwnedAsset(userId, projectId, assetId);
    if (!asset) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Asset not found" }),
        { requestId, userId },
      );
    }

    // --- 5. Go backend にジョブ作成を依頼 ---
    const goResponse = await goFetch("/jobs/analyze", {
      method: "POST",
      body: {
        user_id: userId,
        project_id: projectId,
        input: {
          asset_id: asset.id,
          file_key: asset.object_key_original,
        },
      },
    });

    if (!goResponse.ok) {
      logger.error("[analyze] Go backend error", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "分析ジョブの作成に失敗しました" }),
        { requestId, userId },
      );
    }

    // Go backend の job.Job 型には JSON タグが付いておらず、フィールド名は
    // PascalCase で返る（GET /api/v1/analyze/[jobId] と同じ DTO 形）。
    // 念のため lower-case フォールバックも見て、将来 JSON タグが導入されても
    // 壊れないようにしておく。
    const result = await goResponse.json() as { job?: { ID?: string, id?: string } };
    const jobId = result.job?.ID ?? result.job?.id;
    if (!jobId) {
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "分析ジョブの作成に失敗しました" }),
        { requestId, userId },
      );
    }

    // --- 6. レスポンス ---
    return AppResponse(
      { job_id: jobId, status: "queued" },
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
