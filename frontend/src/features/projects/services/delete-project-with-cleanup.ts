import { deleteAutoThumbnail } from "./auto-thumbnail-storage";

/**
 * プロジェクトをサーバから削除し、端末側の自動サムネイルキャッシュも削除する。
 */
export async function deleteProjectAndClearWorkspace(
  projectId: string,
  deleteFn: (projectId: string) => Promise<unknown>,
): Promise<void> {
  await deleteFn(projectId);
  await deleteAutoThumbnail(projectId).catch(() => {
    // ローカルキャッシュの削除失敗で、サーバ削除を失敗扱いにはしない。
  });
}
