"use client";

import { DiffEditor } from "@monaco-editor/react";
import { X } from "lucide-react";
import { memo } from "react";

type WorkspaceDiffEditorProps = {
  filePath: string
  originalContent: string
  modifiedContent: string
  language: string
  onClose: () => void
};

function WorkspaceDiffEditorComponent({
  filePath,
  originalContent,
  modifiedContent,
  language,
  onClose,
}: WorkspaceDiffEditorProps) {
  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex h-8 shrink-0 items-center justify-between border-b border-(--border-subtle) bg-(--surface-1) px-3">
        <div className="flex items-center gap-2 text-xs text-(--text-secondary)">
          <span className="text-(--text-muted)">リモート</span>
          <span>↔</span>
          <span className="text-(--text-muted)">ローカル</span>
          <span className="ml-2 text-(--text-tertiary)">{filePath}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-sm p-1 text-(--text-muted) transition-colors hover:bg-(--hover-overlay) hover:text-(--text-secondary)"
          aria-label="差分エディタを閉じる"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <DiffEditor
        original={originalContent}
        modified={modifiedContent}
        language={language}
        theme="vs-dark"
        options={{
          readOnly: true,
          renderSideBySide: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontSize: 13,
          lineHeight: 20,
        }}
      />
    </div>
  );
}

export const WorkspaceDiffEditor = memo(WorkspaceDiffEditorComponent);
