import type { Project, ProjectOrder, ProjectsListStatus } from "@v1/projects/schema";
import { getMinioSignedUrl } from "@v1/(lib)/minio";
import { supabaseAdmin } from "@/lib/supabase/server";

export type ProjectRow = {
  id: string
  title: string
  description: string | null
  status: "active" | "archived"
  thumbnail_object_key: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
};

export type ProjectListParams = {
  userId: string
  status: ProjectsListStatus
  q?: string
  limit: number
  cursor?: string | null
  order: ProjectOrder
};

export type ProjectCreateInput = {
  title: string
  description: string | null
};

export type ProjectUpdateInput = Partial<{
  title: string
  description: string | null
  status: "active" | "archived"
  thumbnail_object_key: string | null
  deleted_at: string | null
}>;

const PROJECT_SELECT = "id, title, description, status, thumbnail_object_key, created_at, updated_at, deleted_at";

export const DEFAULT_PROJECT_ORDER: ProjectOrder = "created_at_desc";

export function resolveProjectOrder(order: ProjectOrder) {
  switch (order) {
    case "created_at_asc":
      return { orderBy: "created_at", ascending: true } as const;
    case "updated_at_desc":
      return { orderBy: "updated_at", ascending: false } as const;
    case "updated_at_asc":
      return { orderBy: "updated_at", ascending: true } as const;
    default:
      return { orderBy: "created_at", ascending: false } as const;
  }
}

export async function listProjects(params: ProjectListParams) {
  const supabase = supabaseAdmin();
  const { orderBy, ascending } = resolveProjectOrder(params.order);

  let query = supabase
    .from("projects")
    .select(PROJECT_SELECT)
    .eq("user_id", params.userId);

  if (params.status === "active") {
    query = query.eq("status", "active").is("deleted_at", null);
  }
  else if (params.status === "archived") {
    query = query.eq("status", "archived").not("deleted_at", "is", null);
  }

  if (params.q) {
    query = query.ilike("title", `%${params.q}%`);
  }

  if (params.cursor) {
    query = ascending
      ? query.gt(orderBy, params.cursor)
      : query.lt(orderBy, params.cursor);
  }

  const { data, error } = await query
    .order(orderBy, { ascending })
    .limit(params.limit);

  if (error) {
    throw error;
  }

  return {
    items: (data ?? []) as ProjectRow[],
  };
}

export async function getProjectById(userId: string, projectId: string) {
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("projects")
    .select(PROJECT_SELECT)
    .eq("id", projectId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as ProjectRow | null;
}

export async function createProject(userId: string, payload: ProjectCreateInput) {
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("projects")
    .insert({
      user_id: userId,
      title: payload.title,
      description: payload.description,
    })
    .select(PROJECT_SELECT)
    .single();

  if (error) {
    throw error;
  }

  return data as ProjectRow;
}

export async function updateProject(
  userId: string,
  projectId: string,
  payload: ProjectUpdateInput,
) {
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("projects")
    .update(payload)
    .eq("id", projectId)
    .eq("user_id", userId)
    .select(PROJECT_SELECT)
    .single();

  if (error) {
    throw error;
  }

  return data as ProjectRow;
}

export async function deleteProject(userId: string, projectId: string) {
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("projects")
    .delete()
    .eq("id", projectId)
    .eq("user_id", userId)
    .select(PROJECT_SELECT)
    .single();

  if (error) {
    throw error;
  }

  return data as ProjectRow;
}

/**
 * DB の ProjectRow に thumbnail の署名 URL を付与してレスポンス DTO に変換する。
 * 各 route で重複していた mapProject をここに集約 (M-N6)。
 */
export async function mapProject(row: ProjectRow): Promise<Project> {
  return {
    ...row,
    thumbnail_url: await getMinioSignedUrl({
      objectKey: row.thumbnail_object_key,
      method: "GET",
      expiresIn: 3600,
    }),
  };
}
