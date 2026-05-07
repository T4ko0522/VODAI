/**
 * プロジェクトをサーバから削除する。
 *
 * IndexedDB のローカルキャッシュは廃止済み。
 */
export async function deleteProjectAndClearWorkspace(
  projectId: string,
  deleteFn: (projectId: string) => Promise<unknown>,
): Promise<void> {
  await deleteFn(projectId);
}
