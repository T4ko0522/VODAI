import type { Preference } from "@v1/preferences/schema";
import { PreferenceSchema } from "@v1/preferences/schema";
import { z } from "zod";
import { calculateEffectiveWeight } from "@/lib/preferences/decay";
import { supabaseAdmin } from "@/lib/supabase/server";

// supabaseAdmin() は RLS をバイパスするため、owner guard が唯一の防御線。
// 全 repo 関数の入口で userId を UUID として検証し、空文字や不正値が
// `.eq("user_id", userId)` をすり抜けて全件露出する事故を防ぐ (SEC-CX-01)。
const UserIdSchema = z.string().uuid();

function assertUserId(userId: string): void {
  UserIdSchema.parse(userId);
}

export type PreferenceRow = {
  id: string
  user_id: string
  scope: string
  project_id: string | null
  title: string
  content: string
  tags: string[]
  key: string | null
  value: unknown
  weight: number
  source: string
  evidence: unknown
  is_deleted: boolean
  created_at: string
  updated_at: string
  deleted_at: string | null
};

export type PreferenceUpdateInput = {
  weight?: number
  title?: string
  content?: string
  tags?: string[]
};

export type PreferenceCreateInput = {
  title: string
  content: string
  tags: string[]
  weight: number
};

const PREFERENCE_SELECT = [
  "id",
  "user_id",
  "scope",
  "project_id",
  "title",
  "content",
  "tags",
  "key",
  "value",
  "weight",
  "source",
  "evidence",
  "is_deleted",
  "created_at",
  "updated_at",
  "deleted_at",
].join(", ");

export function mapPreference(row: PreferenceRow, now: Date = new Date()): Preference {
  return PreferenceSchema.parse({
    ...row,
    effective_weight: calculateEffectiveWeight(row.weight, row.updated_at, now),
  });
}

export async function listPreferences(userId: string): Promise<PreferenceRow[]> {
  assertUserId(userId);
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("preference_profiles")
    .select(PREFERENCE_SELECT)
    .eq("user_id", userId)
    .eq("is_deleted", false)
    .order("updated_at", { ascending: false })
    .order("weight", { ascending: false })
    .limit(200);

  if (error) {
    throw error;
  }

  return ((data ?? []) as unknown) as PreferenceRow[];
}

// 設計書 §10: active 嗜好は 1 ユーザー最大 200 件。超過分は GET の
// .limit(200) で見えなくなるため、POST 側で上限を強制する
export async function countActivePreferences(userId: string): Promise<number> {
  assertUserId(userId);
  const supabase = supabaseAdmin();
  const { count, error } = await supabase
    .from("preference_profiles")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_deleted", false);

  if (error) {
    throw error;
  }

  return count ?? 0;
}

// 手動作成は scope=user / project_id=null / source=manual に固定 (設計書 §3.3)
export async function createPreference(
  userId: string,
  payload: PreferenceCreateInput,
): Promise<PreferenceRow> {
  assertUserId(userId);
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("preference_profiles")
    .insert({
      user_id: userId,
      scope: "user",
      project_id: null,
      title: payload.title,
      content: payload.content,
      tags: payload.tags,
      weight: payload.weight,
      source: "manual",
      evidence: {},
    })
    .select(PREFERENCE_SELECT)
    .single();

  if (error) {
    throw error;
  }

  return data as unknown as PreferenceRow;
}

export async function getPreferenceById(id: string, userId: string): Promise<PreferenceRow | null> {
  assertUserId(userId);
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("preference_profiles")
    .select(PREFERENCE_SELECT)
    .eq("id", id)
    .eq("user_id", userId)
    .eq("is_deleted", false)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as PreferenceRow | null;
}

export async function updatePreference(
  id: string,
  userId: string,
  payload: PreferenceUpdateInput,
): Promise<PreferenceRow | null> {
  assertUserId(userId);
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("preference_profiles")
    .update({ ...payload, source: "manual" })
    .eq("id", id)
    .eq("user_id", userId)
    .eq("is_deleted", false)
    .select(PREFERENCE_SELECT)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as PreferenceRow | null;
}

export async function softDeletePreference(
  id: string,
  userId: string,
): Promise<{ id: string } | null> {
  assertUserId(userId);
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("preference_profiles")
    .update({ is_deleted: true, deleted_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .eq("is_deleted", false)
    .select("id")
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as { id: string } | null;
}
