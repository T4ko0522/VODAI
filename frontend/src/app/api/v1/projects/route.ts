import type { Project, ProjectsListQuery } from "@v1/projects/schema";
import type { NextRequest } from "next/server";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyBearer } from "@v1/(lib)/auth";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { getMinioSignedUrl } from "@v1/(lib)/minio";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";
import {
  createProject,
  DEFAULT_PROJECT_ORDER,
  ensureAssetOwnership,
  listProjects,
  resolveProjectOrder,
} from "@v1/projects/data/projectsRepo";
import {
  PostProjectRequestSchema,

  ProjectsListQuerySchema,
} from "@v1/projects/schema";

import "server-only";

export const runtime = "nodejs";

const DEFAULT_LIMIT = 20;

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

function parseQuery(searchParams: URLSearchParams) {
  const entries = Object.fromEntries(searchParams.entries());
  return ProjectsListQuerySchema.safeParse(entries);
}

function isValidDateInput(value: string) {
  return !Number.isNaN(Date.parse(value));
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

function buildNextCursor(items: Project[], query: ProjectsListQuery, limit: number) {
  if (items.length < limit) {
    return null;
  }
  const { orderBy } = resolveProjectOrder(query.order ?? DEFAULT_PROJECT_ORDER);
  const last = items.at(-1);
  if (!last) {
    return null;
  }
  return last[orderBy];
}

export async function GET(request: NextRequest) {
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
      const { user } = await verifyBearer(token);
      userId = user.id;
    }
    catch {
      return AppResponse(
        ...ErrResp.parse({ code: 401, message: "Unauthorized" }),
        { requestId },
      );
    }

    const parsed = parseQuery(request.nextUrl.searchParams);
    if (!parsed.success) {
      const message = parsed.error.flatten().formErrors[0] ?? "クエリが不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const query = parsed.data;
    const limit = query.limit ?? DEFAULT_LIMIT;
    const status = query.status ?? "active";
    const order = query.order ?? DEFAULT_PROJECT_ORDER;

    if (query.cursor && !isValidDateInput(query.cursor)) {
      return AppResponse(
        ...ErrResp.parse({ code: 400, message: "cursor の形式が不正です" }),
        { requestId, userId },
      );
    }

    const { items } = await listProjects({
      userId,
      status,
      q: query.q,
      limit,
      cursor: query.cursor ?? null,
      order,
    });

    const projects = await Promise.all(items.map(mapProject));
    const nextCursor = buildNextCursor(projects, query, limit);

    return AppResponse(
      { items: projects, nextCursor },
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
      const { user } = await verifyBearer(token);
      userId = user.id;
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

    const parsed = PostProjectRequestSchema.safeParse(body);
    if (!parsed.success) {
      const first = parsed.error.flatten().fieldErrors;
      const message
        = first.title?.[0]
          ?? first.description?.[0]
          ?? first.source_asset_id?.[0]
          ?? "入力が不正です";
      return AppResponse(
        ...ErrResp.parse({ code: 400, message }),
        { requestId, userId },
      );
    }

    const payload = parsed.data;
    if (payload.source_asset_id) {
      const owned = await ensureAssetOwnership(userId, payload.source_asset_id);
      if (!owned) {
        return AppResponse(
          ...ErrResp.parse({ code: 400, message: "source_asset_id が不正です" }),
          { requestId, userId },
        );
      }
    }

    const project = await createProject(userId, {
      title: payload.title,
      description: payload.description?.trim() || null,
      source_asset_id: payload.source_asset_id ?? null,
    });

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
