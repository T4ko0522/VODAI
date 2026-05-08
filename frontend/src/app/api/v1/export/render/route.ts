import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { goFetch } from "@v1/(lib)/go-bridge";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { getWorkspaceArtifact } from "@v1/projects/[projectId]/workspace/data/workspaceRepo";
import { getProjectById } from "@v1/projects/data/projectsRepo";
import { ExportRenderRequestSchema, RESOLUTION_MAP } from "../schema";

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

    const parsed = ExportRenderRequestSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.flatten();
      const message = first.formErrors[0] ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const { project_id: projectId, resolution, fps, codec } = parsed.data;

    // --- 3. プロジェクト所有確認 ---
    const project = await getProjectById(userId, projectId);
    if (!project) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Project not found" }),
        { requestId, userId },
      );
    }

    // --- 4. ワークスペース artifact 取得 ---
    const artifact = await getWorkspaceArtifact(userId, projectId);
    if (!artifact) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "ワークスペースが保存されていません。先に保存してください。" }),
        { requestId, userId },
      );
    }

    // --- 5. Go backend にジョブ作成を依頼 ---
    // jobId / output_key の生成はジョブ制御の一部のため Go 側に委譲する
    // (nextjs_backend.md: Next.js は CRUD のみ。状態遷移系は Go の責務)。
    const { width, height } = RESOLUTION_MAP[resolution];
    const goResponse = await goFetch("/jobs/render", {
      method: "POST",
      body: {
        user_id: userId,
        project_id: projectId,
        input: {
          artifact_id: artifact.id,
          artifact_manifest_key: artifact.object_key_manifest,
          composition_id: "MainComposition",
          fps,
          width,
          height,
          codec,
        },
      },
    });

    if (!goResponse.ok) {
      logger.error("[export] Go backend error", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "エクスポートジョブの作成に失敗しました" }),
        { requestId, userId },
      );
    }

    const result = await goResponse.json() as { job?: { id?: string } };
    const createdJobId = result.job?.id;
    if (!createdJobId) {
      logger.error("[export] Go backend response missing job id", { requestId, userId });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "エクスポートジョブの作成に失敗しました" }),
        { requestId, userId },
      );
    }

    // --- 6. レスポンス ---
    return AppResponse(
      { job_id: createdJobId, status: "queued" },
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
