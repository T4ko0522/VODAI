import z from "zod";

/** PATCH body: 更新するフィールドのみ。user_name は 3〜32 文字（DB 制約に合わせる） */
export const PatchProfileRequestSchema = z.object({
  user_name: z
    .string()
    .min(3, "ユーザー名は3文字以上です")
    .max(20, "ユーザー名は20文字以内です")
    .regex(/^[\w-]+$/, "ユーザー名は英数字・アンダースコア・ハイフンのみ使用できます")
    .optional(),
  display_name: z.string().max(256).nullable().optional(),
});

export type PatchProfileRequest = z.infer<typeof PatchProfileRequestSchema>;

export type ProfileResponse = {
  user_name: string | null
  display_name: string | null
  avatar_url: string | null
  plan: string | null
  updated_at: string | null
};
