import { supabaseAdmin } from "@/lib/supabase/server";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type WorkspaceArtifactRow = {
  id: string
  object_key_prefix: string
  object_key_manifest: string
};

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/**
 * プロジェクトの workspace artifact (kind = 'manual') を取得する。
 * 存在しない場合は null を返す。
 */
export async function getWorkspaceArtifact(
  userId: string,
  projectId: string,
): Promise<WorkspaceArtifactRow | null> {
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("code_artifacts")
    .select("id, object_key_prefix, object_key_manifest")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .eq("kind", "manual")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as WorkspaceArtifactRow | null;
}

/**
 * workspace artifact を新規作成する。
 */
export async function createWorkspaceArtifact(params: {
  artifactId: string
  userId: string
  projectId: string
  objectKeyPrefix: string
  objectKeyManifest: string
  bytes: number
}): Promise<WorkspaceArtifactRow> {
  const supabase = supabaseAdmin();
  const { data, error } = await supabase
    .from("code_artifacts")
    .insert({
      id: params.artifactId,
      user_id: params.userId,
      project_id: params.projectId,
      kind: "manual",
      object_key_prefix: params.objectKeyPrefix,
      object_key_manifest: params.objectKeyManifest,
      bytes: params.bytes,
    })
    .select("id, object_key_prefix, object_key_manifest")
    .single();

  if (error) {
    throw error;
  }

  return data as WorkspaceArtifactRow;
}

/**
 * artifact の bytes と updated_at を更新する。
 *
 * supabaseAdmin() を使って RLS をバイパスするため、所有確認は
 * userId を WHERE 条件に必ず含めて防御する。これがないと
 * artifactId に細工された外部入力が通った場合に他ユーザーの
 * artifact を任意更新できてしまう。
 */
export async function updateWorkspaceArtifactBytes(
  artifactId: string,
  userId: string,
  bytes: number,
): Promise<void> {
  const supabase = supabaseAdmin();
  const { error } = await supabase
    .from("code_artifacts")
    .update({ bytes, updated_at: new Date().toISOString() })
    .eq("id", artifactId)
    .eq("user_id", userId);

  if (error) {
    throw error;
  }
}
