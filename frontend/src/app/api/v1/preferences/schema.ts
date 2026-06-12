import z from "zod";

export const PatchPreferenceRequestSchema = z
  .object({
    weight: z.number().min(0.1, "weight は 0.1 以上です").max(100.0, "weight は 100.0 以下です").optional(),
    title: z.string().trim().min(1, "title は空にできません").max(500, "title は 500 文字以内です").optional(),
    content: z.string().trim().max(1000, "content は 1000 文字以内です").optional(),
    tags: z.array(z.string().trim().min(1).max(100)).max(50, "tags は 50 個以内です").optional(),
  })
  .strict();

export type PatchPreferenceRequest = z.infer<typeof PatchPreferenceRequestSchema>;

// source は body で受け取らない (.strict() で 400)。repo 側が常に manual を強制する。
// weight の上限は手動設定レンジ (0.1〜10.0、設計書 §7.1) に固定する —
// 100.0 まで許すのは accept/reject 加算済みの既存値を扱う PATCH のみ
export const CreatePreferenceRequestSchema = z
  .object({
    title: z.string().trim().min(1, "title は空にできません").max(500, "title は 500 文字以内です"),
    content: z.string().trim().max(1000, "content は 1000 文字以内です").default(""),
    tags: z.array(z.string().trim().min(1).max(100)).max(50, "tags は 50 個以内です").default([]),
    weight: z.number().min(0.1, "weight は 0.1 以上です").max(10.0, "weight は 10.0 以下です").default(1.0),
  })
  .strict();

export type CreatePreferenceRequest = z.infer<typeof CreatePreferenceRequestSchema>;

export const PreferenceSourceSchema = z.enum(["chat", "accept_reject", "manual", "system"]);
export type PreferenceSource = z.infer<typeof PreferenceSourceSchema>;

export const PreferenceSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  scope: z.string(),
  project_id: z.string().uuid().nullable(),
  title: z.string(),
  content: z.string(),
  tags: z.array(z.string()),
  key: z.string().nullable(),
  value: z.unknown(),
  weight: z.number(),
  source: PreferenceSourceSchema,
  evidence: z.unknown(),
  is_deleted: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
  deleted_at: z.string().nullable(),
  effective_weight: z.number(),
});

export type Preference = z.infer<typeof PreferenceSchema>;

export const PreferencesListResponseSchema = z.object({
  items: z.array(PreferenceSchema),
});

export type PreferencesListResponse = z.infer<typeof PreferencesListResponseSchema>;

export const PreferenceResponseSchema = z.object({
  item: PreferenceSchema,
});

export type PreferenceResponse = z.infer<typeof PreferenceResponseSchema>;
