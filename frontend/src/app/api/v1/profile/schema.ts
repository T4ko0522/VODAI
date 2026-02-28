import z from "zod";

/** Plan enum: DBの値をバリデーション */
export const PlanSchema = z.enum(["free", "pro", "enterprise"]);
export type Plan = z.infer<typeof PlanSchema>;

/** フォーマット済みPlan（フロントエンド表示用） */
export type FormattedPlan = "Free" | "Pro" | "Enterprise";

const PLAN_FORMAT_MAP: Record<Plan, FormattedPlan> = {
  free: "Free",
  pro: "Pro",
  enterprise: "Enterprise",
} as const;

/** DBのplan値をバリデーション＆フォーマット */
export function formatPlan(plan: unknown): FormattedPlan | null {
  const result = PlanSchema.safeParse(plan);
  if (!result.success)
    return null;
  return PLAN_FORMAT_MAP[result.data];
}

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

export const FormattedPlanSchema = z.enum(["Free", "Pro", "Enterprise"]);

export const ProfileResponseSchema = z.object({
  user_name: z.string().nullable(),
  display_name: z.string().nullable(),
  avatar_url: z.string().nullable(),
  plan: FormattedPlanSchema.nullable(),
  updated_at: z.string().nullable(),
});

export type ProfileResponse = z.infer<typeof ProfileResponseSchema>;
