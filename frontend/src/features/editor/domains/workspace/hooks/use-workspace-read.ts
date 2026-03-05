"use client";

import { useWorkspaceStore } from "../state/workspace-store";

/**
 * workspace-store の読み取り専用サブセットを公開する hook。
 * panels/ など外部ドメインはこの hook のみ import 可能。
 * mutation 関数は一切 export しない。
 */
export function useWorkspaceRead() {
  const files = useWorkspaceStore(s => s.files);
  const directories = useWorkspaceStore(s => s.directories);
  const activeFilePath = useWorkspaceStore(s => s.activeFilePath);
  const hydrationState = useWorkspaceStore(s => s.hydrationState);
  const getFile = useWorkspaceStore(s => s.getFile);
  const getFilesByDirectory = useWorkspaceStore(s => s.getFilesByDirectory);
  return { files, directories, activeFilePath, hydrationState, getFile, getFilesByDirectory };
}
