"use client";

import type * as React from "react";
import { useCallback, useRef, useState } from "react";

/**
 * ドラッグ＆ドロップでファイルを受け取るためのハンドラ。
 *
 * `acceptType` を指定すると `file.type` が指定プレフィックスで始まる
 * ファイルだけが onImport に渡る。例: `"audio/"` で音声のみ許可。
 */
export function useDragDrop(
  onImport: (file: File) => void,
  options: { acceptType?: string } = {},
) {
  const [isDragOver, setIsDragOver] = useState(false);
  const { acceptType } = options;

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      const file = e.dataTransfer.files[0];
      if (!file)
        return;
      if (acceptType && !file.type.startsWith(acceptType))
        return;
      onImport(file);
    },
    [onImport, acceptType],
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
  }, []);

  return { isDragOver, handleDrop, handleDragOver, handleDragLeave };
}

/**
 * 隠しの <input type="file"> を介したファイル選択用フック。
 * trigger() を呼ぶとブラウザのファイル選択ダイアログが開く。
 */
export function useFileInput(onImport: (file: File) => void) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        onImport(file);
      }
    },
    [onImport],
  );

  const trigger = useCallback(() => {
    inputRef.current?.click();
  }, []);

  return { inputRef, handleChange, trigger };
}
