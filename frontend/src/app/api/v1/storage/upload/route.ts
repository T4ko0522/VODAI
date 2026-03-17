import type { WorkspaceManifest, WorkspaceManifestEntry } from "@v1/projects/[projectId]/workspace/schema";
import type { NextRequest } from "next/server";
import { TextEncoder } from "node:util";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { getMinioSignedUrl, readTextFromMinio, uploadToMinio } from "@v1/(lib)/minio";
import { authenticateRequest, getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  createWorkspaceArtifact,
  getWorkspaceArtifact,
} from "@v1/projects/[projectId]/workspace/data/workspaceRepo";
import {
  WorkspaceManifestSchema,
} from "@v1/projects/[projectId]/workspace/schema";
import { UploadInitRequestSchema } from "@v1/storage/schema";

import "server-only";

export const runtime = "nodejs";

const encoder = new TextEncoder();

function buildManifestEntry(params: {
  path: string
  objectKey: string
  contentType: string
}): WorkspaceManifestEntry {
  return {
    path: params.path,
    object_key: params.objectKey,
    language: "binary",
    bytes: 0,
    mime_type: params.contentType,
    is_storage_ref: true,
  };
}

async function loadOrInitManifest(artifact: { id: string, object_key_manifest: string }): Promise<WorkspaceManifest> {
  const manifestText = await readTextFromMinio(artifact.object_key_manifest);
  if (!manifestText) {
    return {
      version: 1,
      artifact_id: artifact.id,
      saved_at: new Date().toISOString(),
      files: [],
    };
  }

  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(manifestText);
  }
  catch {
    throw new Error("Workspace manifest が不正です");
  }

  const parsed = WorkspaceManifestSchema.safeParse(rawManifest);
  if (!parsed.success) {
    throw new Error("Workspace manifest スキーマが不正です");
  }

  return parsed.data;
}

async function saveManifest(artifact: { object_key_manifest: string }, manifest: WorkspaceManifest): Promise<void> {
  await uploadToMinio({
    objectKey: artifact.object_key_manifest,
    body: encoder.encode(JSON.stringify(manifest, null, 2)),
    contentType: "application/json; charset=utf-8",
  });
}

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

    const manifest = await loadOrInitManifest(artifact);
    const nextEntry = buildManifestEntry({
      path: relativePath,
      objectKey,
      contentType: content_type,
    });
    const filteredFiles = manifest.files.filter(file => file.path !== relativePath);
    const savedAt = new Date().toISOString();

    await saveManifest(artifact, {
      ...manifest,
      artifact_id: artifact.id,
      saved_at: savedAt,
      files: [...filteredFiles, nextEntry].sort((a, b) => a.path.localeCompare(b.path)),
    });

    return AppResponse(
      {
        object_key: objectKey,
        put_url: putUrl,
        get_url: null,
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
