import type { NextRequest } from "next/server";
import type { WorkspaceManifest } from "../schema";
import { Buffer } from "node:buffer";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { uploadToMinio } from "@v1/(lib)/minio";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { getProjectById } from "@v1/projects/data/projectsRepo";
import {
  createWorkspaceArtifact,
  getWorkspaceArtifact,
  updateWorkspaceArtifactBytes,
} from "../data/workspaceRepo";
import {
  isSafeFilePath,
  MAX_TOTAL_BYTES,
  SaveWorkspaceRequestSchema,
} from "../schema";

import "server-only";

export const runtime = "nodejs";

const encoder = new TextEncoder();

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

function getContentType(language: string, mimeType?: string): string {
  if (language === "binary" && mimeType) {
    return mimeType;
  }
  switch (language) {
    case "css":
      return "text/css; charset=utf-8";
    case "json":
      return "application/json; charset=utf-8";
    case "html":
      return "text/html; charset=utf-8";
    default:
      // typescript, typescriptreact, javascript, etc.
      return "text/plain; charset=utf-8";
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { projectId } = await params;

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

    // --- 2. projectId 検証 ---
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!UUID_RE.test(projectId)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "projectId が不正です" }),
        { requestId, userId },
      );
    }

    // --- 3. プロジェクト所有確認 ---
    const project = await getProjectById(userId, projectId);
    if (!project) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Project not found" }),
        { requestId, userId },
      );
    }

    // --- 4. リクエストボディ検証 ---
    const body = await request.json().catch(() => null);
    if (!body) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JSON が不正です" }),
        { requestId, userId },
      );
    }

    const parsed = SaveWorkspaceRequestSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.flatten();
      const message
        = first.formErrors[0]
          ?? first.fieldErrors.files?.[0]
          ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const { files } = parsed.data;

    // --- 5. ファイルパス安全確認 ---
    for (const file of files) {
      if (!isSafeFilePath(file.path)) {
        return AppResponse(
          ...ErrResp.parse({ code: 400, message: `不正なファイルパスです: ${file.path}` }),
          { requestId, userId },
        );
      }
    }

    // --- 6. 合計サイズチェック ---
    const encodedFiles = files.map((f) => {
      // ストレージ参照: すでに MinIO にアップロード済み → アップロード不要
      if (f.storage_object_key) {
        return {
          ...f,
          bytes: new Uint8Array(0),
          isBinary: false,
          isStorageRef: true,
          storageObjectKey: f.storage_object_key,
        };
      }

      const isBinary = f.language === "binary" && !!f.data_url;
      let uploadBytes: Uint8Array;
      if (isBinary) {
        // data URL → 生バイナリにデコードして保存（base64 テキスト経由の破損を防止）
        const commaIndex = f.data_url!.indexOf(",");
        const base64Data = commaIndex >= 0 ? f.data_url!.slice(commaIndex + 1) : f.data_url!;
        uploadBytes = Buffer.from(base64Data, "base64");
      }
      else {
        uploadBytes = encoder.encode(f.content);
      }
      return {
        ...f,
        bytes: uploadBytes,
        isBinary,
        isStorageRef: false,
        storageObjectKey: undefined as string | undefined,
      };
    });
    const totalBytes = encodedFiles.reduce((sum, f) => sum + f.bytes.byteLength, 0);

    if (totalBytes > MAX_TOTAL_BYTES) {
      return AppResponse(
        ...ErrResp.parse({
          code: 400,
          message: `合計サイズが上限（${MAX_TOTAL_BYTES / 1024 / 1024} MB）を超えています`,
        }),
        { requestId, userId },
      );
    }

    // --- 7. artifact レコード upsert ---
    let artifact = await getWorkspaceArtifact(userId, projectId);

    if (!artifact) {
      const artifactId = crypto.randomUUID();
      const prefix = `artifacts/${userId}/${projectId}/${artifactId}/files/`;
      const manifestKey = `artifacts/${userId}/${projectId}/${artifactId}/manifest.json`;

      artifact = await createWorkspaceArtifact({
        artifactId,
        userId,
        projectId,
        objectKeyPrefix: prefix,
        objectKeyManifest: manifestKey,
        bytes: 0, // 後で更新
      });
    }

    const { id: artifactId, object_key_prefix: prefix, object_key_manifest: manifestKey } = artifact;

    // --- 8. 各ファイルを MinIO にアップロード ---
    const manifestEntries: WorkspaceManifest["files"] = [];

    await Promise.all(
      encodedFiles.map(async (file) => {
        // ストレージ参照: すでに MinIO にあるのでアップロードしない
        if (file.isStorageRef && file.storageObjectKey) {
          const entry: WorkspaceManifest["files"][number] = {
            path: file.path,
            object_key: file.storageObjectKey,
            language: file.language,
            bytes: 0,
            is_storage_ref: true,
          };
          if (file.mime_type) {
            entry.mime_type = file.mime_type;
          }
          manifestEntries.push(entry);
          return;
        }

        const objectKey = `${prefix}${file.path}`;
        await uploadToMinio({
          objectKey,
          body: file.bytes,
          contentType: getContentType(file.language, file.mime_type),
        });
        const entry: WorkspaceManifest["files"][number] = {
          path: file.path,
          object_key: objectKey,
          language: file.language,
          bytes: file.bytes.byteLength,
        };
        if (file.mime_type) {
          entry.mime_type = file.mime_type;
        }
        if (file.isBinary) {
          entry.is_raw_binary = true;
        }
        manifestEntries.push(entry);
      }),
    );

    // --- 9. manifest.json をアップロード ---
    const savedAt = new Date().toISOString();
    const manifest: WorkspaceManifest = {
      version: 1,
      artifact_id: artifactId,
      saved_at: savedAt,
      files: manifestEntries,
    };

    await uploadToMinio({
      objectKey: manifestKey,
      body: encoder.encode(JSON.stringify(manifest, null, 2)),
      contentType: "application/json; charset=utf-8",
    });

    // --- 10. bytes を DB 更新 ---
    await updateWorkspaceArtifactBytes(artifactId, totalBytes);

    // --- 11. レスポンス ---
    return AppResponse(
      {
        artifact_id: artifactId,
        file_count: files.length,
        bytes: totalBytes,
        saved_at: savedAt,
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
