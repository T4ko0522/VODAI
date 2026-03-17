import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { getMinioSignedUrl } from "@v1/(lib)/minio";
import { authenticateRequest, getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { createWorkspaceArtifact, getWorkspaceArtifact } from "@v1/projects/[projectId]/workspace/data/workspaceRepo";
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

    // 既存の artifact を取得、無ければ新規作成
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
    const objectKey = `${artifact.object_key_prefix}public/${sub_dir}/${uniqueId}-${safeName}`;

    const putUrl = await getMinioSignedUrl({
      objectKey,
      method: "PUT",
      expiresIn: 900,
      contentType: content_type,
    });

    if (!putUrl) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "署名URLの生成に失敗しました" }),
        { requestId, userId },
      );
    }

    return AppResponse(
      {
        object_key: objectKey,
        put_url: putUrl,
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
