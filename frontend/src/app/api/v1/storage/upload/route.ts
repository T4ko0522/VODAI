import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { goFetch } from "@v1/(lib)/go-bridge";
import { authenticateRequest, getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  createWorkspaceArtifact,
  getWorkspaceArtifact,
} from "@v1/projects/[projectId]/workspace/data/workspaceRepo";
import { getProjectById } from "@v1/projects/data/projectsRepo";
import { UploadInitRequestSchema } from "@v1/storage/schema";

import "server-only";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const token = getToken(request);
    if (!token) {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

    let userId: string;
    try {
      userId = await authenticateRequest(token);
    }
    catch {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

    const body = await request.json().catch(() => null);
    if (!body) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JSON が不正です" }),
        { requestId, userId },
      );
    }

    const parsed = UploadInitRequestSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.flatten().fieldErrors;
      const message
        = first.project_id?.[0]
          ?? first.sub_dir?.[0]
          ?? first.file_name?.[0]
          ?? first.content_type?.[0]
          ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const { project_id, sub_dir, file_name, content_type } = parsed.data;

    // プロジェクト所有確認: 他ユーザーの project_id に紐付いた artifact を作らせない
    const project = await getProjectById(userId, project_id);
    if (!project) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Project not found" }),
        { requestId, userId },
      );
    }

    let artifact = await getWorkspaceArtifact(userId, project_id);
    if (!artifact) {
      const artifactId = crypto.randomUUID();
      const prefix = `artifacts/${userId}/${project_id}/${artifactId}/files/`;
      const manifestKey = `artifacts/${userId}/${project_id}/${artifactId}/manifest.json`;
      artifact = await createWorkspaceArtifact({
        artifactId,
        userId,
        projectId: project_id,
        objectKeyPrefix: prefix,
        objectKeyManifest: manifestKey,
        bytes: 0,
      });
    }

    const safeName = file_name.replace(/[^\w.-]/g, "_");
    const uniqueId = crypto.randomUUID();
    const relativePath = `public/${sub_dir}/${uniqueId}-${safeName}`;
    const objectKey = `${artifact.object_key_prefix}${relativePath}`;

    // manifest.json の RMW + Conditional Put は複数オブジェクトをまたぐ複合操作
    // のため Go 側に委譲する (nextjs_backend.md「複雑な一貫性は Go 側」)。
    const goResponse = await goFetch("/storage/workspace/manifest/upsert", {
      method: "POST",
      userId,
      body: {
        manifest_key: artifact.object_key_manifest,
        artifact_id: artifact.id,
        entry: {
          path: relativePath,
          object_key: objectKey,
          language: "binary",
          bytes: 0,
          mime_type: content_type,
          is_storage_ref: true,
        },
      },
    });

    if (!goResponse.ok) {
      logger.error("[storage/upload] manifest upsert failed", {
        status: goResponse.status,
        requestId,
        userId,
      });
      return AppResponse(
        ...ErrResp.parse({ code: 502, message: "manifest 更新に失敗しました" }),
        { requestId, userId },
      );
    }

    return AppResponse(
      {
        object_key: objectKey,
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
