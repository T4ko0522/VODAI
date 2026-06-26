"use client";

import type { TextOverlayStyle } from "../../../types";
import type { TextPreset } from "./panel-presets";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const SIGNATURE_FIELDS = [
  "color",
  "fontSize",
  "fontFamily",
  "fontWeight",
  "backgroundColor",
  "backgroundOpacity",
  "strokes",
  "dropShadows",
  "textShadow",
] as const;

type SignatureField = (typeof SIGNATURE_FIELDS)[number];

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// eslint-disable-next-line react-refresh/only-export-components -- isCustomized はダイアログと同一ファイルに閉じるコントラクト上の要件 (3_contract.md F-D-04)
export function isCustomized(overlay: TextOverlayStyle, presets: TextPreset[]): boolean {
  return !presets.some(p =>
    SIGNATURE_FIELDS.every(f =>
      deepEqual(
        overlay[f as keyof TextOverlayStyle],
        (p.overlay as Record<SignatureField, unknown>)[f],
      ),
    ),
  );
}

type BulkStyleConfirmDialogProps = {
  open: boolean
  customizedCount: number
  totalCount: number
  onConfirm: () => void
  onCancel: () => void
};

export function BulkStyleConfirmDialog({
  open,
  customizedCount,
  totalCount,
  onConfirm,
  onCancel,
}: BulkStyleConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v)
          onCancel();
      }}
    >
      <DialogContent className="max-w-sm border-(--border-default) bg-(--surface-0)">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-white">
            スタイルを一括適用
          </DialogTitle>
        </DialogHeader>
        <p className="text-sm text-(--text-secondary)">
          {totalCount}
          {" "}
          件中
          {" "}
          {customizedCount}
          {" "}
          件がカスタマイズ済みです。上書きしますか?
        </p>
        <DialogFooter className="gap-2">
          <Button
            type="button"
            onClick={onCancel}
            className="bg-(--surface-2) text-(--text-secondary) hover:bg-(--surface-3)"
          >
            キャンセル
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            className="bg-(--accent) text-white hover:bg-(--accent-hover)"
          >
            上書き
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
