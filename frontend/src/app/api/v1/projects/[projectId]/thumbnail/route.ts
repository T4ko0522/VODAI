import type { Project } from "@v1/projects/schema";
import type { NextRequest } from "next/server";
import { Buffer } from "node:buffer";
import { apiLogger, logger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { deleteFromMinio, getMinioSignedUrl, uploadToMinio } from "@v1/(lib)/minio";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import { getProjectById, updateProject } from "@v1/projects/data/projectsRepo";
import z from "zod";

import "server-only";

export const runtime = "nodejs";

const THUMBNAIL_MAX_BYTES = 5 * 1024 * 1024; // 5MB
const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

const ProjectIdSchema = z.string().uuid("projectId が不正です");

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

function getExtension(mimeType: string): string {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    default:
      return "jpg";
  }
}

async function mapProject(row: {
  id: string
  title: string
  description: string | null
  status: "active" | "archived"
  source_asset_id: string | null
  thumbnail_object_key: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}): Promise<Project> {
  return {
    ...row,
    thumbnail_url: await getMinioSignedUrl({
      objectKey: row.thumbnail_object_key,
      method: "GET",
      expiresIn: 3600,
    }),
  };
}

export async function POST(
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
        ...ErrResp.parse({ code: 400, message: idParsed.error.flatten().formErrors[0] ?? "projectId が不正です" }),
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

    const formData = await request.formData();
    const file = formData.get("thumbnail");

    if (!(file instanceof File)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "サムネイル画像を選択してください" }),
        { requestId, userId },
      );
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JPEG / PNG / WebP / GIF のみアップロードできます" }),
        { requestId, userId },
      );
    }

    if (file.size > THUMBNAIL_MAX_BYTES) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "ファイルサイズは 5MB 以内にしてください" }),
        { requestId, userId },
      );
    }

    const ext = getExtension(file.type);
    const timestamp = Date.now();
    const objectKey = `thumbnails/${userId}/${projectId}/${timestamp}.${ext}`;

    const buffer = Buffer.from(await file.arrayBuffer());
    await uploadToMinio({
      objectKey,
      body: buffer,
      contentType: file.type,
    });

    // 古いサムネイルを削除
    if (project.thumbnail_object_key) {
      await deleteFromMinio(project.thumbnail_object_key).catch(() => {
        // 削除失敗は無視
      });
    }

    const updated = await updateProject(userId, projectId, {
      thumbnail_object_key: objectKey,
    });

    return AppResponse(
      { project: await mapProject(updated) },
      undefined,
      { requestId, userId },
    );
  }
  catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    logger.error(
      "thumbnail POST failed",
      err.message,
      err.stack,
      { requestId },
    );
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "サムネイルのアップロードに失敗しました" }),
      { requestId, errorMessage: err.message },
    );
  }
}

export async function DELETE(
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
        ...ErrResp.parse({ code: 400, message: idParsed.error.flatten().formErrors[0] ?? "projectId が不正です" }),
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

    if (project.thumbnail_object_key) {
      await deleteFromMinio(project.thumbnail_object_key).catch(() => {
        // 削除失敗は無視
      });
    }

    const updated = await updateProject(userId, projectId, {
      thumbnail_object_key: null,
    });

    return AppResponse(
      { project: await mapProject(updated) },
      undefined,
      { requestId, userId },
    );
  }
  catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    logger.error(
      "thumbnail DELETE failed",
      err.message,
      err.stack,
      { requestId },
    );
    return AppResponse(
      ...ErrResp.parse({ code: 500, message: "サムネイルの削除に失敗しました" }),
      { requestId, errorMessage: err.message },
    );
  }
}
