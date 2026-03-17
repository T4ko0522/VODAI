import type { NextRequest } from "next/server";
import { Buffer } from "node:buffer";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { getMinioSignedUrl, readBinaryFromMinio, readTextFromMinio } from "@v1/(lib)/minio";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { getProjectById } from "@v1/projects/data/projectsRepo";
import { getWorkspaceArtifact } from "../data/workspaceRepo";
import { WorkspaceManifestSchema } from "../schema";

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

    // --- 4. artifact レコード取得 ---
    const artifact = await getWorkspaceArtifact(userId, projectId);
    if (!artifact) {
      // 保存済みワークスペースなし → クライアントはテンプレートで初期化する
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Workspace not found" }),
        { requestId, userId },
      );
    }

    // --- 5. manifest.json を取得・パース ---
    const manifestText = await readTextFromMinio(artifact.object_key_manifest);
    if (!manifestText) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Workspace manifest not found" }),
        { requestId, userId },
      );
    }

    let rawManifest: unknown;
    try {
      rawManifest = JSON.parse(manifestText);
    }
    catch {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "Workspace manifest が不正です" }),
        { requestId, userId },
      );
    }

    const manifestParsed = WorkspaceManifestSchema.safeParse(rawManifest);
    if (!manifestParsed.success) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "Workspace manifest スキーマが不正です" }),
        { requestId, userId },
      );
    }

    const manifest = manifestParsed.data;

    // --- 6. 各ファイルを MinIO から並列取得 ---
    const SIGNED_URL_EXPIRY = 86_400; // 24 hours

    const fileResults = await Promise.all(
      manifest.files.map(async (entry) => {
        const isBinary = !!entry.mime_type && entry.language === "binary";
        const result: {
          path: string
          content: string
          language: string
          data_url?: string
          mime_type?: string
          storage_object_key?: string
        } = {
          path: entry.path,
          content: "",
          language: entry.language,
        };

        if (entry.is_storage_ref) {
          // ストレージ参照: 署名付き URL を生成して直接アクセス可能にする
          const signedUrl = await getMinioSignedUrl({
            objectKey: entry.object_key,
            method: "GET",
            expiresIn: SIGNED_URL_EXPIRY,
          });
          if (!signedUrl) {
            throw new Error(`Failed to generate signed URL: ${entry.path}`);
          }
          result.data_url = signedUrl;
          result.mime_type = entry.mime_type;
          result.storage_object_key = entry.object_key;
        }
        else if (isBinary && entry.is_raw_binary) {
          // 新フォーマット: 生バイナリが MinIO に保存 → 署名付き URL を返す
          const signedUrl = await getMinioSignedUrl({
            objectKey: entry.object_key,
            method: "GET",
            expiresIn: SIGNED_URL_EXPIRY,
          });
          if (!signedUrl) {
            // フォールバック: base64 で返す
            const rawBytes = await readBinaryFromMinio(entry.object_key);
            if (rawBytes === null) {
              throw new Error(`File not found in storage: ${entry.path}`);
            }
            const base64 = Buffer.from(rawBytes).toString("base64");
            result.data_url = `data:${entry.mime_type};base64,${base64}`;
          }
          else {
            result.data_url = signedUrl;
            result.storage_object_key = entry.object_key;
          }
          result.mime_type = entry.mime_type;
        }
        else if (isBinary) {
          // レガシーフォーマット: data URL テキストが MinIO に保存されている
          const stored = await readTextFromMinio(entry.object_key);
          if (stored === null) {
            throw new Error(`File not found in storage: ${entry.path}`);
          }
          result.data_url = stored;
          result.mime_type = entry.mime_type;
        }
        else {
          // テキストファイル
          const stored = await readTextFromMinio(entry.object_key);
          if (stored === null) {
            throw new Error(`File not found in storage: ${entry.path}`);
          }
          result.content = stored;
        }

        return result;
      }),
    );

    // --- 7. レスポンス ---
    return AppResponse(
      {
        artifact_id: manifest.artifact_id,
        saved_at: manifest.saved_at,
        files: fileResults,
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
