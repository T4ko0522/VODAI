import type { WorkspaceFile } from "../state/workspace-store";
import type { ApiWorkspaceFile } from "./workspace-api";

export type FileChangeStatus = "added" | "modified" | "deleted";

export type FileChange = {
  path: string
  status: FileChangeStatus
  isBinary: boolean
};

export type WorkspaceDiffResult = {
  changes: FileChange[]
  addedCount: number
  modifiedCount: number
  deletedCount: number
};

/**
 * ローカルファイルとリモートファイルの差分を計算する純粋関数。
 * - ローカルのみ → added
 * - リモートのみ → deleted
 * - 両方にあり content が異なる → modified
 * - 両方にあり content が同一 → 結果に含めない
 * - バイナリ (language === "binary") は dataUrl の有無・値で比較
 */
export function computeWorkspaceDiff(
  localFiles: Map<string, WorkspaceFile>,
  remoteFiles: ApiWorkspaceFile[],
): WorkspaceDiffResult {
  const remoteByPath = new Map<string, ApiWorkspaceFile>();
  for (const rf of remoteFiles) {
    remoteByPath.set(rf.path, rf);
  }

  const changes: FileChange[] = [];

  // ローカルファイルを走査
  for (const [path, local] of localFiles) {
    const remote = remoteByPath.get(path);
    const isBinary = local.language === "binary";

    if (!remote) {
      // ローカルのみ → added
      changes.push({ path, status: "added", isBinary });
      continue;
    }

    // 両方に存在 → 内容比較
    if (isBinary) {
      const localDataUrl = local.dataUrl ?? "";
      const remoteDataUrl = remote.data_url ?? "";
      if (localDataUrl !== remoteDataUrl) {
        changes.push({ path, status: "modified", isBinary: true });
      }
    }
    else {
      if (local.content !== remote.content) {
        changes.push({ path, status: "modified", isBinary: false });
      }
    }
  }

  // リモートのみに存在するファイル → deleted
  for (const [path, remote] of remoteByPath) {
    if (!localFiles.has(path)) {
      const isBinary = remote.language === "binary";
      changes.push({ path, status: "deleted", isBinary });
    }
  }

  // パスでソート
  changes.sort((a, b) => a.path.localeCompare(b.path));

  let addedCount = 0;
  let modifiedCount = 0;
  let deletedCount = 0;
  for (const c of changes) {
    if (c.status === "added")
      addedCount++;
    else if (c.status === "modified")
      modifiedCount++;
    else deletedCount++;
  }

  return { changes, addedCount, modifiedCount, deletedCount };
}
