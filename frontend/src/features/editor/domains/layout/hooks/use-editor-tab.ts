"use client";

import type * as React from "react";
import { useCallback, useRef, useState } from "react";

export type EditorTab = "code" | "preview" | "diff";

type UseEditorTabResult = {
  editorTab: EditorTab
  setEditorTab: React.Dispatch<React.SetStateAction<EditorTab>>
};

export function useEditorTab(activeFilePath: string | null): UseEditorTabResult {
  const tabByFilePathRef = useRef(new Map<string, EditorTab>());
  const [, forceUpdate] = useState(0);

  const editorTab: EditorTab = activeFilePath
    ? (tabByFilePathRef.current.get(activeFilePath) ?? "code")
    : "preview";

  const setEditorTab: React.Dispatch<React.SetStateAction<EditorTab>> = useCallback((next) => {
    if (!activeFilePath) {
      return;
    }
    const current = tabByFilePathRef.current.get(activeFilePath) ?? "code";
    const resolved = typeof next === "function" ? next(current) : next;
    tabByFilePathRef.current.set(activeFilePath, resolved);
    forceUpdate(v => v + 1);
  }, [activeFilePath]);

  return {
    editorTab,
    setEditorTab,
  };
}
