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

// バッチ署名URL用。media リストの URL を一括で fresh signed URL に解決するときに使う。
// method は GET 固定 (バッチで PUT する用途が無いため)、expires_in も省略可。
export const BatchSignedUrlRequestSchema = z.object({
  object_keys: z.array(z.string().trim().min(1).max(1024))
    .min(1, "object_keys は 1 件以上必要です")
    .max(128, "object_keys は最大 128 件まで"),
  expires_in: z.coerce.number().int().min(60).max(86_400).optional(),
});

export type BatchSignedUrlRequest = z.infer<typeof BatchSignedUrlRequestSchema>;

export const BatchSignedUrlResponseSchema = z.object({
  // 入力で渡した object_keys と同順・同件数。
  // 所有権チェックに失敗、もしくは MinIO 側で署名生成に失敗した要素は url=null で返す。
  items: z.array(z.object({
    object_key: z.string(),
    url: z.string().nullable(),
  })),
  expires_in: z.number().int(),
});

export type BatchSignedUrlResponse = z.infer<typeof BatchSignedUrlResponseSchema>;

export const UploadSubDirSchema = z.enum(["media", "audio", "fonts"]);
export type UploadSubDir = z.infer<typeof UploadSubDirSchema>;

export const UploadInitRequestSchema = z.object({
  project_id: z.string().uuid("project_id が不正です"),
  sub_dir: UploadSubDirSchema,
  file_name: z.string().trim().min(1, "file_name は必須です").max(255),
  content_type: z.string().trim().min(1, "content_type は必須です").max(255),
});
