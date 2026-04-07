/**
 * render_outputs テーブルのクエリ
 */

import { supabaseAdmin } from "@/lib/supabase/server";

import "server-only";

export type RenderOutputRow = {
  id: string
  job_id: string
  kind: string
  object_key: string
  bytes: number
  duration_ms: number | null
};

/**
 * job_id から render_outputs の mp4 レコードを取得する。
 */
export async function getRenderOutput(
  jobId: string,
): Promise<RenderOutputRow | null> {
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("render_outputs")
    .select("id, job_id, kind, object_key, bytes, duration_ms")
    .eq("job_id", jobId)
    .eq("kind", "mp4")
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as RenderOutputRow | null;
}
