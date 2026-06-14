"use client";

import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  selectedCount: number
  isDeleting: boolean
  onSelectAll: () => void
  onClearSelection: () => void
  onBulkDelete: () => void
};

export function BulkActionBar({
  selectedCount,
  isDeleting,
  onSelectAll,
  onClearSelection,
  onBulkDelete,
}: Props) {
  if (selectedCount === 0) {
    return null;
  }

  return (
    <div className="flex items-center gap-3 rounded-lg border bg-muted/50 px-4 py-3">
      <span className="text-base font-medium">
        {selectedCount}
        {" "}
        件選択中
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onSelectAll}
        disabled={isDeleting}
        className="text-base"
      >
        すべて選択
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={onClearSelection}
        disabled={isDeleting}
        className="text-base"
      >
        選択を解除
      </Button>
      <Button
        type="button"
        variant="destructive"
        size="sm"
        onClick={onBulkDelete}
        disabled={isDeleting}
        className="ml-auto flex items-center gap-2 text-base"
      >
        {isDeleting
          ? <Loader2 className="size-4 animate-spin" />
          : <Trash2 className="size-4" />}
        選択を削除
      </Button>
    </div>
  );
}
