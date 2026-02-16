"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BillingContent } from "@/features/billing/BillingContent";

type BillingModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
};

/**
 * 請求コンテンツをモーダルで表示するラッパー。
 * 他画面（例: ヘッダーからの「請求」）で開くときに使用する。
 */
export function BillingModal({ open, onOpenChange }: BillingModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>請求</DialogTitle>
        </DialogHeader>
        <BillingContent />
      </DialogContent>
    </Dialog>
  );
}
