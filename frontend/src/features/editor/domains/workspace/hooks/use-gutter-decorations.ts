import { useEffect, useRef } from "react";

import { computeLineDiff } from "../services/line-diff";
import { getCleanFileContent, hasCleanSnapshot } from "../state/clean-snapshot";

const DEBOUNCE_MS = 300;

const DECORATION_CLASS: Record<string, string> = {
  added: "dirty-diff-added",
  modified: "dirty-diff-modified",
  deleted: "dirty-diff-deleted",
};

/** deltaDecorations が存在するかの型ガード */
function hasDecorationApi(
  editor: unknown,
): editor is { deltaDecorations: (old: string[], dec: unknown[]) => string[] } {
  return (
    typeof editor === "object"
    && editor !== null
    && "deltaDecorations" in editor
    && typeof (editor as Record<string, unknown>).deltaDecorations === "function"
  );
}

/**
 * Monaco エディタのガターに dirty diff デコレーションを適用するフック。
 * clean snapshot（リモート保存版）と現在のコンテンツを比較し、
 * 追加/変更/削除された行をリアルタイムに色付きバーで表示する。
 */
export function useGutterDecorations(
  editor: unknown,
  filePath: string | null,
  content: string | undefined,
): void {
  const decorationIdsRef = useRef<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ファイル切り替え時にデコレーションをリセット
  useEffect(() => {
    decorationIdsRef.current = [];
  }, [filePath]);

  useEffect(() => {
    if (!editor || !hasDecorationApi(editor) || !filePath || content === undefined) {
      return;
    }

    // 型ガードを通過した editor を capture
    const ed = editor;

    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      timerRef.current = null;

      if (!hasCleanSnapshot()) {
        // スナップショットがない場合（スクラッチモード等）はデコレーションなし
        decorationIdsRef.current = ed.deltaDecorations(decorationIdsRef.current, []);
        return;
      }

      const cleanContent = getCleanFileContent(filePath);
      // リモート版にファイルが存在しない → 全行が "added"
      const base = cleanContent ?? "";

      const diffs = computeLineDiff(base, content);

      const newDecorations = diffs.map(entry => ({
        range: {
          startLineNumber: entry.lineNumber,
          startColumn: 1,
          endLineNumber: entry.lineNumber,
          endColumn: 1,
        },
        options: {
          isWholeLine: true,
          linesDecorationsClassName: DECORATION_CLASS[entry.type],
        },
      }));

      decorationIdsRef.current = ed.deltaDecorations(
        decorationIdsRef.current,
        newDecorations,
      );
    }, DEBOUNCE_MS);

    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [editor, filePath, content]);
}
