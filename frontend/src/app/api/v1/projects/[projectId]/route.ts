import type { Project } from "@v1/projects/schema";
import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { getMinioSignedUrl } from "@v1/(lib)/minio";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  deleteProject,
  ensureAssetOwnership,
  getProjectById,
  updateProject,
} from "@v1/projects/data/projectsRepo";
import {
  PatchProjectRequestSchema,
} from "@v1/projects/schema";
import z from "zod";

import "server-only";

export const runtime = "nodejs";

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

function isValidThumbnailKey(userId: string, projectId: string, key: string) {
  return key.startsWith(`thumbnails/${userId}/${projectId}/`);
}

function isRestorable(deletedAt: string | null) {
  if (!deletedAt) {
    return true;
  }
  const base = new Date(deletedAt);
  if (Number.isNaN(base.getTime())) {
    return false;
  }
  const limit = new Date(base);
  limit.setDate(limit.getDate() + 30);
  return limit.getTime() >= Date.now();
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

    return AppResponse(
      { project: await mapProject(project) },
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

export async function PATCH(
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

    const body = await request.json().catch(() => null);
    if (!body) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "JSON が不正です" }),
        { requestId, userId },
      );
    }

    const parsed = PatchProjectRequestSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.flatten().fieldErrors;
      const message
        = first.title?.[0]
          ?? first.description?.[0]
          ?? first.status?.[0]
          ?? first.source_asset_id?.[0]
          ?? first.thumbnail_object_key?.[0]
          ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const payload = parsed.data;
    if (Object.keys(payload).length === 0) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "更新する項目がありません" }),
        { requestId, userId },
      );
    }

    const current = await getProjectById(userId, projectId);
    if (!current) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Not Found" }),
        { requestId, userId },
      );
    }

    if (payload.source_asset_id) {
      const owned = await ensureAssetOwnership(userId, payload.source_asset_id);
      if (!owned) {
        return AppResponse(
          ...ErrResp.parse({ code: 400, message: "source_asset_id が不正です" }),
          { requestId, userId },
        );
      }
    }

    if (payload.thumbnail_object_key) {
      if (!isValidThumbnailKey(userId, projectId, payload.thumbnail_object_key)) {
        return AppResponse(
          ...ErrResp.parse({ code: 400, message: "thumbnail_object_key が不正です" }),
          { requestId, userId },
        );
      }
    }

    const updatePayload: Parameters<typeof updateProject>[2] = {};

    if (payload.title !== undefined) {
      updatePayload.title = payload.title.trim();
    }
    if (payload.description !== undefined) {
      const trimmed = payload.description?.trim() ?? "";
      updatePayload.description = trimmed === "" ? null : trimmed;
    }
    if (payload.source_asset_id !== undefined) {
      updatePayload.source_asset_id = payload.source_asset_id ?? null;
    }
    if (payload.thumbnail_object_key !== undefined) {
      updatePayload.thumbnail_object_key = payload.thumbnail_object_key ?? null;
    }

    if (payload.status !== undefined) {
      const nowIso = new Date().toISOString();
      if (payload.status === "archived") {
        updatePayload.status = "archived";
        updatePayload.deleted_at = nowIso;
      }
      else {
        if (current.status === "archived" && !isRestorable(current.deleted_at)) {
          return AppResponse(
            ...ErrResp.parse({ code: 400, message: "アーカイブからの復元は30日以内のみ可能です" }),
            { requestId, userId },
          );
        }
        updatePayload.status = "active";
        updatePayload.deleted_at = null;
      }
    }

    if (Object.keys(updatePayload).length === 0) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "更新する項目がありません" }),
        { requestId, userId },
      );
    }

    const updated = await updateProject(userId, projectId, updatePayload);

    return AppResponse(
      { project: await mapProject(updated) },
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

    const current = await getProjectById(userId, projectId);
    if (!current) {
      return AppResponse(
        ...ErrResp.parse({ code: 404, message: "Not Found" }),
        { requestId, userId },
      );
    }

    const deleted = await deleteProject(userId, projectId);

    return AppResponse(
      { project: await mapProject(deleted) },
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
