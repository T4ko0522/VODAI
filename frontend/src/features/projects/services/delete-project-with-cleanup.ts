import { clearWorkspace } from "@/features/editor/domains/workspace/services/workspace-persistence";

/**
 * プロジェクトをサーバから削除し、ローカル IndexedDB に残った
 * workspace キャッシュを併せて削除する。
 *
 * - API 削除に失敗した場合は IDB を変更しない (副作用の不整合を防ぐ)
 * - API 削除成功後の IDB クリア失敗は best-effort としてログのみで握りつぶす。
 *   サーバ側削除済みなのに UI を削除失敗扱いにすると、再削除で 404 になり
 *   一覧の不整合が解消されないため。古いローカルキャッシュは次回 hydrate 時に
 *   workspace-store 側で自然に弾かれる。
 */
export async function deleteProjectAndClearWorkspace(
  projectId: string,
  deleteFn: (projectId: string) => Promise<unknown>,
): Promise<void> {
  await deleteFn(projectId);
  try {
    await clearWorkspace(projectId);
  }
  catch (error) {
    console.warn(`workspace cache cleanup failed for project ${projectId}`, error);
  }
}
