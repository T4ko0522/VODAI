/**
 * リモート保存版のファイルデータをメモリ上に保持するスナップショット。
 * ガターインジケーター（dirty diff）の基準、および
 * ソース管理パネル（自動 diff 再計算）の基準として使用する。
 *
 * Zustand ストアにしないのは、デコレーション計算が React レンダリングサイクルと
 * 無関係なため、imperative アクセスで十分であるため。
 */

export type CleanFileData = {
  content: string
  language: string
  dataUrl?: string
  mimeType?: string
  storageObjectKey?: string
};

let snapshot: Map<string, CleanFileData> | null = null;

/**
 * ファイル群の「クリーン」状態を設定する。
 * hydration / save 成功時に呼び出す。
 */
export function setCleanSnapshot(files: Map<string, CleanFileData>): void {
  snapshot = new Map(files);
}

/**
 * 指定パスのクリーンコンテンツを取得する。
 * スナップショットが未設定またはパスが存在しない場合は undefined。
 */
export function getCleanFileContent(path: string): string | undefined {
  return snapshot?.get(path)?.content;
}

/** スナップショット全体を取得する（diff-store の自動再計算で使用） */
export function getCleanSnapshot(): Map<string, CleanFileData> | null {
  return snapshot;
}

/** スナップショットが設定済みかどうか */
export function hasCleanSnapshot(): boolean {
  return snapshot !== null;
}

/** スナップショットをクリアする（resetWorkspace 時に呼び出す） */
export function clearCleanSnapshot(): void {
  snapshot = null;
}
