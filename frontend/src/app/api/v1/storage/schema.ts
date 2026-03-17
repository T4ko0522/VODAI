import z from "zod";

export const SignedUrlMethodSchema = z.enum(["GET", "PUT"]);
export type SignedUrlMethod = z.infer<typeof SignedUrlMethodSchema>;

export const SignedUrlRequestSchema = z.object({
  object_key: z.string().trim().min(1, "object_key は必須です").max(1024, "object_key が長すぎます"),
  method: SignedUrlMethodSchema,
  expires_in: z.coerce.number().int().min(60).max(3600).optional(),
  content_type: z.string().trim().min(1).max(255).optional(),
});

export type SignedUrlRequest = z.infer<typeof SignedUrlRequestSchema>;

export const SignedUrlResponseSchema = z.object({
  object_key: z.string(),
  method: SignedUrlMethodSchema,
  expires_in: z.number().int(),
  url: z.string(),
});

export type SignedUrlResponse = z.infer<typeof SignedUrlResponseSchema>;

export const UploadSubDirSchema = z.enum(["media", "audio", "fonts"]);
export type UploadSubDir = z.infer<typeof UploadSubDirSchema>;

export const UploadInitRequestSchema = z.object({
  project_id: z.string().uuid("project_id が不正です"),
  sub_dir: UploadSubDirSchema,
  file_name: z.string().trim().min(1, "file_name は必須です").max(255),
  content_type: z.string().trim().min(1, "content_type は必須です").max(255),
});
