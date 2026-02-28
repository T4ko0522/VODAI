import z from "zod";

export const ProjectStatusSchema = z.enum(["active", "archived"]);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const ProjectsListStatusSchema = z.enum(["active", "archived", "all"]);
export type ProjectsListStatus = z.infer<typeof ProjectsListStatusSchema>;

export const ProjectOrderSchema = z.enum([
  "created_at_desc",
  "created_at_asc",
  "updated_at_desc",
  "updated_at_asc",
]);
export type ProjectOrder = z.infer<typeof ProjectOrderSchema>;

export const ProjectSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  description: z.string().nullable(),
  status: ProjectStatusSchema,
  source_asset_id: z.string().uuid().nullable(),
  thumbnail_object_key: z.string().nullable(),
  thumbnail_url: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
});

export type Project = z.infer<typeof ProjectSchema>;

export const ProjectsListQuerySchema = z.object({
  status: ProjectsListStatusSchema.optional(),
  q: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().trim().min(1).optional(),
  order: ProjectOrderSchema.optional(),
});

export type ProjectsListQuery = z.infer<typeof ProjectsListQuerySchema>;

export const PostProjectRequestSchema = z.object({
  title: z.string().trim().min(1, "タイトルは必須です").max(120, "タイトルは120文字以内です"),
  description: z.string().trim().max(2000, "説明は2000文字以内です").nullable().optional(),
  source_asset_id: z.string().uuid("source_asset_id は UUID 形式である必要があります").nullable().optional(),
});

export type PostProjectRequest = z.infer<typeof PostProjectRequestSchema>;

export const PatchProjectRequestSchema = z.object({
  title: z.string().trim().min(1, "タイトルは必須です").max(120, "タイトルは120文字以内です").optional(),
  description: z.string().trim().max(2000, "説明は2000文字以内です").nullable().optional(),
  status: ProjectStatusSchema.optional(),
  source_asset_id: z.string().uuid("source_asset_id は UUID 形式である必要があります").nullable().optional(),
  thumbnail_object_key: z.string().trim().min(1, "thumbnail_object_key は空にできません").nullable().optional(),
});

export type PatchProjectRequest = z.infer<typeof PatchProjectRequestSchema>;

export const ProjectResponseSchema = z.object({
  project: ProjectSchema,
});

export type ProjectResponse = z.infer<typeof ProjectResponseSchema>;

export const ProjectsListResponseSchema = z.object({
  items: z.array(ProjectSchema),
  nextCursor: z.string().nullable(),
});

export type ProjectsListResponse = z.infer<typeof ProjectsListResponseSchema>;
