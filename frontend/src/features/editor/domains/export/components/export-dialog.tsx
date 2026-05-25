"use client";

import type { Codec, ExportStatus, Fps, Resolution } from "../state/export-store";
import { Download, Loader2, RotateCcw, X } from "lucide-react";
import { useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useExportStore } from "../state/export-store";

type ExportDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onStartExport: () => Promise<void>
  onCancel: () => Promise<void>
  onRetry: () => Promise<void>
};

const RESOLUTION_OPTIONS: { value: Resolution, label: string }[] = [
  { value: "720p", label: "720p (HD)" },
  { value: "1080p", label: "1080p (Full HD)" },
  { value: "4k", label: "4K (UHD)" },
];

const FPS_OPTIONS: { value: Fps, label: string }[] = [
  { value: 24, label: "24fps（映画調）" },
  { value: 30, label: "30fps（標準）" },
  { value: 60, label: "60fps（なめらか）" },
];

const CODEC_OPTIONS: { value: Codec, label: string }[] = [
  { value: "h264", label: "H.264（互換性重視）" },
  { value: "h265", label: "H.265（高圧縮）" },
];

function isActiveStatus(status: ExportStatus): boolean {
  return status === "queued" || status === "running" || status === "uploading" || status === "cancel_requested";
}

export function ExportDialog({
  open,
  onOpenChange,
  onStartExport,
  onCancel,
  onRetry,
}: ExportDialogProps) {
  const status = useExportStore(s => s.status);
  const error = useExportStore(s => s.error);
  const downloadUrl = useExportStore(s => s.downloadUrl);
  const settings = useExportStore(s => s.settings);
  const setSettings = useExportStore(s => s.setSettings);

  const handleExport = useCallback(async () => {
    await onStartExport();
  }, [onStartExport]);

  const isProcessing = isActiveStatus(status);
  const canChangeSettings = status === "idle" || status === "failed" || status === "cancelled" || status === "dlq";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md border-(--border-default) bg-(--surface-0)">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold text-white">
            エクスポート
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          {/* 設定セクション */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label className="text-sm text-(--text-secondary)">解像度</Label>
              <div className="flex gap-2">
                {RESOLUTION_OPTIONS.map(opt => (
                  <Button
                    key={opt.value}
                    type="button"
                    disabled={!canChangeSettings}
                    onClick={() => setSettings({ resolution: opt.value })}
                    className={`flex-1 px-3 py-2 text-sm ${
                      settings.resolution === opt.value
                        ? "bg-(--accent) text-white"
                        : "bg-(--surface-2) text-(--text-secondary) hover:bg-(--surface-3)"
                    }`}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-sm text-(--text-secondary)">フレームレート</Label>
              <div className="flex gap-2">
                {FPS_OPTIONS.map(opt => (
                  <Button
                    key={opt.value}
                    type="button"
                    disabled={!canChangeSettings}
                    onClick={() => setSettings({ fps: opt.value })}
                    className={`flex-1 px-3 py-2 text-sm ${
                      settings.fps === opt.value
                        ? "bg-(--accent) text-white"
                        : "bg-(--surface-2) text-(--text-secondary) hover:bg-(--surface-3)"
                    }`}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-sm text-(--text-secondary)">コーデック</Label>
              <div className="flex gap-2">
                {CODEC_OPTIONS.map(opt => (
                  <Button
                    key={opt.value}
                    type="button"
                    disabled={!canChangeSettings}
                    onClick={() => setSettings({ codec: opt.value })}
                    className={`flex-1 px-3 py-2 text-sm ${
                      settings.codec === opt.value
                        ? "bg-(--accent) text-white"
                        : "bg-(--surface-2) text-(--text-secondary) hover:bg-(--surface-3)"
                    }`}
                  >
                    {opt.label}
                  </Button>
                ))}
              </div>
            </div>
          </div>

          {/* ステータス表示 */}
          {status !== "idle" && (
            <div className="rounded-md border border-(--border-default) bg-(--surface-1) p-3">
              <StatusDisplay status={status} error={error} />
            </div>
          )}

          {/* アクションボタン */}
          <div className="flex items-center justify-end gap-2">
            {isProcessing && (
              <Button
                type="button"
                onClick={() => void onCancel()}
                className="bg-(--surface-2) text-(--text-secondary) hover:bg-(--surface-3)"
              >
                <X className="mr-1.5 size-4" />
                キャンセル
              </Button>
            )}

            {(status === "failed" || status === "dlq") && (
              <Button
                type="button"
                onClick={() => void onRetry()}
                className="bg-(--surface-2) text-(--text-secondary) hover:bg-(--surface-3)"
              >
                <RotateCcw className="mr-1.5 size-4" />
                リトライ
              </Button>
            )}

            {status === "done" && downloadUrl && (
              <Button
                type="button"
                asChild
                className="bg-(--accent) text-white hover:bg-(--accent-hover)"
              >
                <a href={downloadUrl} download>
                  <Download className="mr-1.5 size-4" />
                  ダウンロード
                </a>
              </Button>
            )}

            {canChangeSettings && (
              <Button
                type="button"
                onClick={() => void handleExport()}
                className="bg-(--accent) text-white hover:bg-(--accent-hover)"
              >
                エクスポート開始
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StatusDisplay({ status, error }: { status: ExportStatus, error: string | null }) {
  switch (status) {
    case "queued":
      return (
        <div className="flex items-center gap-2 text-sm text-(--text-secondary)">
          <Loader2 className="size-4 animate-spin" />
          キューに追加されました...
        </div>
      );
    case "running":
      return (
        <div className="flex items-center gap-2 text-sm text-(--text-secondary)">
          <Loader2 className="size-4 animate-spin" />
          レンダリング中...
        </div>
      );
    case "uploading":
      return (
        <div className="flex items-center gap-2 text-sm text-(--text-secondary)">
          <Loader2 className="size-4 animate-spin" />
          アップロード中...
        </div>
      );
    case "cancel_requested":
      return (
        <div className="flex items-center gap-2 text-sm text-(--text-secondary)">
          <Loader2 className="size-4 animate-spin" />
          キャンセル処理中...
        </div>
      );
    case "done":
      return (
        <div className="text-sm text-green-400">
          エクスポート完了
        </div>
      );
    case "failed":
    case "dlq":
      return (
        <div className="text-sm text-red-400">
          エラー:
          {" "}
          {error ?? "不明なエラーが発生しました"}
        </div>
      );
    case "cancelled":
      return (
        <div className="text-sm text-(--text-tertiary)">
          キャンセルされました
        </div>
      );
    default:
      return null;
  }
}
