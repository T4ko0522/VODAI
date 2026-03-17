"use client";

import { useCallback } from "react";
import { useWorkspaceStore } from "../../workspace/state/workspace-store";

/**
 * メディア/オーディオインポート時にワークスペースの public/ にバイナリエントリを即座に配置する。
 * blob URL を使い同期的にエントリを作成する（FileReader 不要）。
 * アップロード完了後に uploadAndReplaceUrl が署名付き URL で差し替える。
 */
export function useMediaWorkspaceSync(onImport: (file: File) => void) {
  const createBinaryFile = useWorkspaceStore(s => s.createBinaryFile);
  return useCallback(
    (file: File) => {
      onImport(file);
      const subDir = file.type.startsWith("audio/") ? "audio" : "media";
      const blobUrl = URL.createObjectURL(file);
      createBinaryFile(`public/${subDir}/${file.name}`, blobUrl, file.type);
    },
    [onImport, createBinaryFile],
  );
}
