"use client";

import { useCallback } from "react";
import { useWorkspaceStore } from "../../workspace/state/workspace-store";

/**
 * メディア/オーディオインポート時にワークスペースの public/ にもバイナリファイルを配置する。
 * タイムライン用の onImport はそのまま呼び出す。
 */
export function useMediaWorkspaceSync(onImport: (file: File) => void) {
  const createBinaryFile = useWorkspaceStore(s => s.createBinaryFile);
  return useCallback(
    (file: File) => {
      onImport(file);
      const subDir = file.type.startsWith("audio/") ? "audio" : "media";
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        createBinaryFile(`public/${subDir}/${file.name}`, dataUrl, file.type);
      };
      reader.onerror = () => {
        console.error(`メディアファイルの読み込みに失敗しました: ${file.name}`, reader.error);
      };
      reader.readAsDataURL(file);
    },
    [onImport, createBinaryFile],
  );
}
