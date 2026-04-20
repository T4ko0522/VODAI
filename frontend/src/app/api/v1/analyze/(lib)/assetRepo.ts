import { supabaseAdmin } from "@/lib/supabase/server";

import "server-only";

export type AssetRow = {
  id: string
  user_id: string
  project_id: string
  object_key_original: string
  deleted_at: string | null
};

/**
 * userId が所有する asset を project_id と一緒に引く。
 * 所有者不一致や論理削除済みの場合は null。
 */
export async function getOwnedAsset(
  userId: string,
  projectId: string,
  assetId: string,
): Promise<AssetRow | null> {
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("assets")
    .select("id, user_id, project_id, object_key_original, deleted_at")
    .eq("id", assetId)
    .eq("user_id", userId)
    .eq("project_id", projectId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error || !data) {
    return null;
  }
  return data as AssetRow;
}
