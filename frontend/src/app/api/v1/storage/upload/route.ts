import type { WorkspaceManifest, WorkspaceManifestEntry } from "@v1/projects/[projectId]/workspace/schema";
import type { NextRequest } from "next/server";
import { TextEncoder } from "node:util";
import { apiLogger } from "@v1/(lib)/apiLogger";
import {
  isPreconditionFailed,
  readTextFromMinioWithEtag,
  uploadToMinio,
} from "@v1/(lib)/minio";
import { authenticateRequest, getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  createWorkspaceArtifact,
  getWorkspaceArtifact,
} from "@v1/projects/[projectId]/workspace/data/workspaceRepo";
import {
  WorkspaceManifestSchema,
} from "@v1/projects/[projectId]/workspace/schema";
import { getProjectById } from "@v1/projects/data/projectsRepo";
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

type ManifestSnapshot = {
  manifest: WorkspaceManifest
  /** 既存マニフェストの ETag。新規なら null（If-None-Match: * で書き込む）。 */
  etag: string | null
};

async function loadOrInitManifest(
  artifact: { id: string, object_key_manifest: string },
): Promise<ManifestSnapshot> {
  const loaded = await readTextFromMinioWithEtag(artifact.object_key_manifest);
  if (!loaded) {
    return {
      manifest: {
        version: 1,
        artifact_id: artifact.id,
        saved_at: new Date().toISOString(),
        files: [],
      },
      etag: null,
    };
  }

  let rawManifest: unknown;
  try {
    rawManifest = JSON.parse(loaded.text);
  }
  catch {
    throw new Error("Workspace manifest が不正です");
  }

  const parsed = WorkspaceManifestSchema.safeParse(rawManifest);
  if (!parsed.success) {
    throw new Error("Workspace manifest スキーマが不正です");
  }

  return { manifest: parsed.data, etag: loaded.etag };
}

async function saveManifest(
  artifact: { object_key_manifest: string },
  manifest: WorkspaceManifest,
  options: { ifMatch?: string, ifNoneMatch?: string },
): Promise<void> {
  await uploadToMinio({
    objectKey: artifact.object_key_manifest,
    body: encoder.encode(JSON.stringify(manifest, null, 2)),
    contentType: "application/json; charset=utf-8",
    ifMatch: options.ifMatch,
    ifNoneMatch: options.ifNoneMatch,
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

    const nextEntry = buildManifestEntry({
      path: relativePath,
      objectKey,
      contentType: content_type,
    });

    // Conditional Put + リトライで manifest の RMW を直列化する
    // (S3/MinIO の If-Match/If-None-Match による楽観的並行制御)
    const MAX_RETRIES = 5;
    let lastError: unknown = null;
    let committed = false;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      const snapshot = await loadOrInitManifest(artifact);
      const filteredFiles = snapshot.manifest.files.filter(
        file => file.path !== relativePath,
      );
      const savedAt = new Date().toISOString();
      const nextManifest: WorkspaceManifest = {
        ...snapshot.manifest,
        artifact_id: artifact.id,
        saved_at: savedAt,
        files: [...filteredFiles, nextEntry].sort((a, b) =>
          a.path.localeCompare(b.path),
        ),
      };

      try {
        await saveManifest(artifact, nextManifest, {
          ifMatch: snapshot.etag ?? undefined,
          ifNoneMatch: snapshot.etag === null ? "*" : undefined,
        });
        committed = true;
        break;
      }
      catch (error) {
        if (isPreconditionFailed(error)) {
          lastError = error;
          continue;
        }
        throw error;
      }
    }

    if (!committed) {
      throw lastError ?? new Error("Failed to commit manifest after retries");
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
      error,
    );
  }
}
