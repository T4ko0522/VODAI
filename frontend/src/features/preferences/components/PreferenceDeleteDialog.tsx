"use client";

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type Props = {
  isOpen: boolean
  targetCount: number
  isDeleting: boolean
  onConfirm: () => void
  onCancel: () => void
};

export function PreferenceDeleteDialog({
  isOpen,
  targetCount,
  isDeleting,
  onConfirm,
  onCancel,
}: Props) {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isDeleting) {
          onCancel();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>嗜好を忘れる</DialogTitle>
          <DialogDescription>
            {targetCount === 1
              ? "この嗜好を削除します。この操作は取り消せません。"
              : `選択した ${targetCount} 件の嗜好を削除します。この操作は取り消せません。`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            disabled={isDeleting}
            className="text-base"
          >
            キャンセル
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={onConfirm}
            disabled={isDeleting}
            className="flex items-center gap-2 text-base"
          >
            {isDeleting && <Loader2 className="size-4 animate-spin" />}
            忘れる
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
