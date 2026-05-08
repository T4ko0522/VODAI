import type { Session, User } from "@supabase/supabase-js";
import { formatPlan, FormattedPlanSchema } from "@v1/profile/schema";

import { z } from "zod";

/**
 * クライアントへ返すユーザー DTO。Supabase の User オブジェクトから
 * 必要最低限のフィールドのみを抽出する（aud / role / app_metadata 等は除外）。
 */
export const AuthUserDTOSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email().nullable(),
  email_confirmed_at: z.string().nullable(),
  // 既知の表示用キーを optional に宣言し、その他のキーは unknown で受ける。
  user_metadata: z
    .object({
      user_name: z.string().optional(),
      username: z.string().optional(),
      name: z.string().optional(),
      display_name: z.string().optional(),
      avatar_url: z.string().optional(),
    })
    .catchall(z.unknown()),
});
export type AuthUserDTO = z.infer<typeof AuthUserDTOSchema>;

export function toAuthUserDTO(user: User): AuthUserDTO {
  return {
    id: user.id,
    email: user.email ?? null,
    email_confirmed_at: user.email_confirmed_at ?? null,
    user_metadata: user.user_metadata ?? {},
  };
}

/**
 * クライアントへ返すプロフィール DTO（plan は表示用にフォーマット済み）。
 */
export const AuthProfileDTOSchema = z.object({
  user_name: z.string().nullable(),
  display_name: z.string().nullable(),
  avatar_url: z.string().nullable(),
  plan: FormattedPlanSchema.nullable(),
  updated_at: z.string().nullable(),
});
export type AuthProfileDTO = z.infer<typeof AuthProfileDTOSchema>;

type ProfileRow = {
  user_name?: string | null
  display_name?: string | null
  avatar_url?: string | null
  plan?: unknown
  updated_at?: string | null
};

export function toAuthProfileDTO(profile: ProfileRow | null | undefined): AuthProfileDTO | null {
  if (!profile) {
    return null;
  }
  return {
    user_name: profile.user_name ?? null,
    display_name: profile.display_name ?? null,
    avatar_url: profile.avatar_url ?? null,
    plan: formatPlan(profile.plan),
    updated_at: profile.updated_at ?? null,
  };
}

/**
 * ログイン系レスポンス共通形。
 * - token: access_token のみ（refresh_token は HttpOnly Cookie でのみ管理）。
 * - user: AuthUserDTO（生 Supabase オブジェクトを返さない）。
 * - profile: AuthProfileDTO | null。
 */
export const AuthLoginResponseSchema = z.object({
  token: z.string(),
  user: AuthUserDTOSchema,
  profile: AuthProfileDTOSchema.nullable(),
});
export type AuthLoginResponse = z.infer<typeof AuthLoginResponseSchema>;

export function buildAuthLoginResponse(params: {
  session: Session
  user: User
  profile: ProfileRow | null | undefined
}): AuthLoginResponse {
  return {
    token: params.session.access_token,
    user: toAuthUserDTO(params.user),
    profile: toAuthProfileDTO(params.profile),
  };
}
