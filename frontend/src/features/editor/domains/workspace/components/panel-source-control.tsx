"use client";

import type { KeyboardEvent } from "react";
import type { FileChange, FileChangeStatus } from "../services/workspace-diff";
import { Minus, Pencil, Plus, RefreshCw, RotateCcw } from "lucide-react";
import { memo, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PanelHeader } from "../../panels/primitives/panel-primitives";
import { hasCleanSnapshot } from "../state/clean-snapshot";
import { useWorkspaceDiffStore } from "../state/workspace-diff-store";

type PanelSourceControlProps = {
  projectId: string
  onClose: () => void
  onSelectDiffFile: (path: string) => void
};

const STATUS_CONFIG: Record<FileChangeStatus, { icon: typeof Plus, color: string, label: string }> = {
  added: { icon: Plus, color: "text-green-400", label: "追加" },
  modified: { icon: Pencil, color: "text-yellow-400", label: "変更" },
  deleted: { icon: Minus, color: "text-red-400", label: "削除" },
};

function FileChangeRow({
  change,
  isSelected,
  onSelect,
  onRevert,
}: {
  change: FileChange
  isSelected: boolean
  onSelect: () => void
  onRevert: () => void
}) {
  const config = STATUS_CONFIG[change.status];
  const Icon = config.icon;

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={handleKeyDown}
      className={cn(
        "group flex w-full cursor-pointer items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-(--ring) focus-visible:outline-none",
        isSelected ? "bg-(--hover-overlay)" : "hover:bg-(--hover-overlay)/50",
      )}
    >
      <Icon className={cn("size-3.5 shrink-0", config.color)} />
      <span className="min-w-0 flex-1 truncate text-(--text-secondary)">
        {change.path}
        {change.isBinary && <span className="ml-1.5 text-xs text-(--text-muted)">(バイナリ)</span>}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRevert();
        }}
        className="shrink-0 rounded-sm p-1 text-(--text-muted) opacity-0 transition-opacity group-hover:opacity-100 hover:bg-(--hover-overlay) hover:text-(--text-secondary)"
        aria-label={`${change.path} をリバート`}
      >
        <RotateCcw className="size-3.5" />
      </button>
    </div>
  );
}

function PanelSourceControlComponent({ projectId, onClose, onSelectDiffFile }: PanelSourceControlProps) {
  const diffComputeState = useWorkspaceDiffStore(s => s.diffComputeState);
  const diffResult = useWorkspaceDiffStore(s => s.diffResult);
  const diffError = useWorkspaceDiffStore(s => s.diffError);
  const selectedDiffPath = useWorkspaceDiffStore(s => s.selectedDiffPath);
  const fetchRemoteAndCompute = useWorkspaceDiffStore(s => s.fetchRemoteAndCompute);
  const setSelectedDiffPath = useWorkspaceDiffStore(s => s.setSelectedDiffPath);
  const revertFile = useWorkspaceDiffStore(s => s.revertFile);
  const revertAllFiles = useWorkspaceDiffStore(s => s.revertAllFiles);

  const handleCheck = useCallback(() => {
    void fetchRemoteAndCompute(projectId);
  }, [fetchRemoteAndCompute, projectId]);

  const handleRevertAll = useCallback(() => {
    // eslint-disable-next-line no-alert -- リバートは破壊的操作のため確認ダイアログが必要
    if (!window.confirm("すべての変更をリモート版にリバートしますか？この操作は元に戻せません。"))
      return;
    revertAllFiles();
  }, [revertAllFiles]);

  const handleSelectFile = useCallback((path: string) => {
    setSelectedDiffPath(path);
    onSelectDiffFile(path);
  }, [setSelectedDiffPath, onSelectDiffFile]);

  const hasChanges = diffResult && diffResult.changes.length > 0;

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="ソース管理" onClose={onClose}>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          onClick={handleCheck}
          disabled={diffComputeState === "loading"}
          aria-label="変更を確認"
        >
          <RefreshCw className={cn("size-3.5", diffComputeState === "loading" && "animate-spin")} />
        </Button>
        {hasChanges && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={handleRevertAll}
            aria-label="すべてリバート"
          >
            <RotateCcw className="size-3.5" />
          </Button>
        )}
      </PanelHeader>

      <div className="flex flex-1 flex-col overflow-y-auto">
        {diffComputeState === "idle" && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
            <p className="text-sm text-(--text-muted)">
              {hasCleanSnapshot()
                ? "変更を検出中..."
                : "リモートデータがありません"}
            </p>
          </div>
        )}

        {diffComputeState === "loading" && (
          <div className="flex flex-1 items-center justify-center p-4">
            <p className="text-sm text-(--text-muted)">リモートを取得中...</p>
          </div>
        )}

        {diffComputeState === "error" && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4">
            <p className="text-sm text-red-400">{diffError ?? "エラーが発生しました"}</p>
            <Button variant="outline" size="sm" onClick={handleCheck}>
              再試行
            </Button>
          </div>
        )}

        {diffComputeState === "ready" && !hasChanges && (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4">
            <p className="text-sm text-(--text-muted)">変更はありません</p>
          </div>
        )}

        {diffComputeState === "ready" && hasChanges && (
          <>
            <div className="flex items-center gap-3 border-b border-(--border-default) px-4 py-2 text-xs text-(--text-muted)">
              {diffResult.addedCount > 0 && (
                <span className="text-green-400">
                  +
                  {diffResult.addedCount}
                  {" "}
                  追加
                </span>
              )}
              {diffResult.modifiedCount > 0 && (
                <span className="text-yellow-400">
                  ~
                  {diffResult.modifiedCount}
                  {" "}
                  変更
                </span>
              )}
              {diffResult.deletedCount > 0 && (
                <span className="text-red-400">
                  -
                  {diffResult.deletedCount}
                  {" "}
                  削除
                </span>
              )}
            </div>
            <div className="flex flex-col gap-0.5 p-2">
              {diffResult.changes.map(change => (
                <FileChangeRow
                  key={change.path}
                  change={change}
                  isSelected={selectedDiffPath === change.path}
                  onSelect={() => handleSelectFile(change.path)}
                  onRevert={() => revertFile(change.path)}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export const PanelSourceControl = memo(PanelSourceControlComponent);
