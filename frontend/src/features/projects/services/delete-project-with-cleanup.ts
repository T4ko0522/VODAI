import { clearWorkspace } from "@/features/editor/domains/workspace/services/workspace-persistence";

/**
 * プロジェクトをサーバから削除し、ローカル IndexedDB に残った
 * workspace キャッシュを併せて削除する。
 *
 * - API 削除に失敗した場合は IDB を変更しない (副作用の不整合を防ぐ)
 * - API 削除成功後の IDB クリア失敗は呼び出し側へ伝播する
 */
export async function deleteProjectAndClearWorkspace(
  projectId: string,
  deleteFn: (projectId: string) => Promise<unknown>,
): Promise<void> {
  await deleteFn(projectId);
  await clearWorkspace(projectId);
}
