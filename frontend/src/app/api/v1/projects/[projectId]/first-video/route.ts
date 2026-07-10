import type { NextRequest } from "next/server";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { getMinioSignedUrl, readTextFromMinio } from "@v1/(lib)/minio";
import { getToken } from "@v1/(lib)/storage";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { getProjectById } from "@v1/projects/data/projectsRepo";
import z from "zod";
import { getWorkspaceArtifact } from "../workspace/data/workspaceRepo";
import { WorkspaceManifestSchema } from "../workspace/schema";

import "server-only";

export const runtime = "nodejs";

const ProjectIdSchema = z.string().uuid("projectId が不正です");

const SIGNED_URL_EXPIRY = 900;

export type FirstVideoResponse = {
  data_url: string
  mime_type: string
  object_key: string
};

function isVideoEntry(entry: {
  mime_type?: string
  is_raw_binary?: boolean
  is_storage_ref?: boolean
}): boolean {
  if (!entry.mime_type?.startsWith("video/")) {
    return false;
  }
  return entry.is_raw_binary === true || entry.is_storage_ref === true;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { AppResponse } = apiLogger(request);
  const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();

  try {
    const { projectId } = await params;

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

    const idParsed = ProjectIdSchema.safeParse(projectId);
    if (!idParsed.success) {
      return AppResponse(
        ...ErrResp.parse({
          code: 400,
          message: idParsed.error.flatten().formErrors[0] ?? "projectId が不正です",
        }),
        { requestId, userId },
      );
    }

    const project = await getProjectById(userId, projectId);
    if (!project) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Not Found" }),
        { requestId, userId },
      );
    }

    const artifact = await getWorkspaceArtifact(userId, projectId);
    if (!artifact) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "No video available" }),
        { requestId, userId },
      );
    }

    const manifestText = await readTextFromMinio(artifact.object_key_manifest);
    if (!manifestText) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "No video available" }),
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

    // manifest.files は保存時の追加順を保つ。最初に登場する video/* を採用する。
    const videoEntry = manifestParsed.data.files.find(isVideoEntry);
    if (!videoEntry || !videoEntry.mime_type) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "No video available" }),
        { requestId, userId },
      );
    }

    const signedUrl = await getMinioSignedUrl({
      objectKey: videoEntry.object_key,
      method: "GET",
      expiresIn: SIGNED_URL_EXPIRY,
    });
    if (!signedUrl) {
      return AppResponse(
        ...ErrResp.parse({ code: 500, message: "署名付き URL の生成に失敗しました" }),
        { requestId, userId },
      );
    }

    const body: FirstVideoResponse = {
      data_url: signedUrl,
      mime_type: videoEntry.mime_type,
      object_key: videoEntry.object_key,
    };

    return AppResponse(body, undefined, { requestId, userId });
  }
  catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    logger.error(
      "first-video GET failed",
      err.message,
      err.stack,
      { requestId },
    );
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "Internal Server Error" }),
      { requestId, errorMessage: err.message },
    );
  }
}
