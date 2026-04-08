"use client";

import type * as React from "react";
import type { MediaItem } from "../../../types";
import { AlertCircle, Frown, Loader2, Music, Volume2 } from "lucide-react";
import { memo, useCallback, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PlusIcon, TrashIcon } from "../../../shared/components/icons";
import { useMediaWorkspaceSync } from "../hooks/use-media-workspace-sync";

type PanelAudioProps = {
  media: MediaItem[]
  onSelect: (item: MediaItem) => void
  selectedId: string | null
  onAddToTimeline: (item: MediaItem) => void
  onImport: (file: File) => void
  onRemove: (item: MediaItem) => void
};

type AudioItemProps = {
  item: MediaItem
  isSelected: boolean
  onSelect: (item: MediaItem) => void
  onAddToTimeline: (item: MediaItem) => void
  onRemove: (item: MediaItem) => void
};

const AudioItem = memo(({
  item,
  isSelected,
  onSelect,
  onAddToTimeline,
  onRemove,
}: AudioItemProps) => {
  const handleRemove = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onRemove(item);
    },
    [item, onRemove],
  );

  const handleAdd = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onAddToTimeline(item);
    },
    [item, onAddToTimeline],
  );

  const handleSelect = useCallback(() => {
    onSelect(item);
  }, [item, onSelect]);

  const handleDragStart = useCallback((e: React.DragEvent) => {
    e.dataTransfer.setData("application/vnd.vodai.media-id", item.id);
    e.dataTransfer.effectAllowed = "copy";
  }, [item.id]);

  const cardClass = isSelected
    ? "border-neutral-700 bg-(--surface-2) ring-1 ring-neutral-700 ring-inset"
    : "border-transparent bg-transparent hover:border-(--border-default) hover:bg-(--surface-2)";
  const labelClass = isSelected ? "text-white" : "text-neutral-400 group-hover:text-neutral-200";

  const isUploading = item.status === "uploading" || item.status === "generating";
  const isError = item.status === "error";

  return (
    <div
      className={`group relative flex cursor-pointer gap-3 rounded-lg border p-2 transition-all select-none ${cardClass} ${isUploading ? "opacity-70" : ""}`}
      onClick={handleSelect}
      draggable={!isUploading}
      onDragStart={handleDragStart}
    >
      <div className="relative flex size-12 shrink-0 items-center justify-center rounded-sm border border-(--border-default) bg-(--surface-1)">
        {isUploading
          ? <Loader2 className="size-5 animate-spin text-neutral-400" />
          : isError
            ? <AlertCircle className="size-5 text-red-400" />
            : <Volume2 className="size-5 text-neutral-500" />}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <p className={`truncate text-[11px] leading-tight font-medium ${labelClass}`}>
          {item.prompt || "Audio Track"}
        </p>

        <div className="flex items-center justify-between">
          <span className="font-mono text-[9px] text-neutral-600">
            {item.duration > 0 ? `${item.duration.toFixed(1)}s` : "—"}
          </span>

          <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              className="transform rounded-sm p-1.5 text-neutral-600 transition-all hover:scale-110 hover:bg-red-900/30 hover:text-red-400"
              aria-label="ライブラリから削除"
              title="ライブラリから削除"
              onClick={handleRemove}
            >
              <TrashIcon className="size-3" />
            </button>
            <button
              type="button"
              className="transform rounded-sm bg-neutral-800 p-1.5 text-neutral-500 transition-all hover:scale-110 hover:bg-(--accent-primary) hover:text-white"
              aria-label="タイムラインに追加"
              title="タイムラインに追加"
              onClick={handleAdd}
            >
              <PlusIcon className="size-2.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
AudioItem.displayName = "AudioItem";

function useDragDrop(onImport: (file: File) => void) {
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      const file = e.dataTransfer.files[0];
      if (file && file.type.startsWith("audio/")) {
        onImport(file);
      }
    },
    [onImport],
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

function useFileInput(onImport: (file: File) => void) {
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

export const PanelAudio = memo(({
  media,
  onSelect,
  selectedId,
  onAddToTimeline,
  onImport,
  onRemove,
}: PanelAudioProps) => {
  const audioItems = media.filter(m => m.type === "audio");
  const syncedImport = useMediaWorkspaceSync(onImport);
  const { isDragOver, handleDrop, handleDragOver, handleDragLeave } = useDragDrop(syncedImport);
  const { inputRef, handleChange, trigger } = useFileInput(syncedImport);

  return (
    <div
      className={`relative flex h-full flex-col ${isDragOver ? "ring-2 ring-(--accent-primary) ring-inset" : ""}`}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <div className="flex shrink-0 items-center justify-center border-b border-(--border-default) p-3">
        <input
          type="file"
          ref={inputRef}
          accept="audio/*"
          onChange={handleChange}
          hidden
          aria-hidden
        />
        <Button
          type="button"
          size="sm"
          onClick={trigger}
          className="border-0 bg-[linear-gradient(135deg,var(--accent-primary),var(--accent-secondary))] text-white hover:opacity-90"
        >
          オーディオをインポート
        </Button>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {audioItems.length === 0
          ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-xs text-neutral-500">
                <Frown className="size-10 text-neutral-500" aria-hidden />
                <p className="text-center text-neutral-400">オーディオが存在しません</p>
                <p className="text-center text-neutral-400">
                  デバイスからのドラッグアンドドロップで
                  <br />
                  オーディオをインポートできます
                </p>
                <button
                  type="button"
                  onClick={trigger}
                  className="rounded-lg bg-(--hover-overlay) px-4 py-2 font-medium text-neutral-300 transition-colors hover:bg-(--active-overlay) hover:text-white"
                >
                  オーディオをインポート
                </button>
              </div>
            )
          : audioItems.map(item => (
              <AudioItem
                key={item.id}
                item={item}
                isSelected={selectedId === item.id}
                onSelect={onSelect}
                onAddToTimeline={onAddToTimeline}
                onRemove={onRemove}
              />
            ))}
      </div>

      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-(--accent-primary)/20 backdrop-blur-sm">
          <p className="flex flex-col items-center gap-2 font-medium text-white">
            <Music className="size-12 shrink-0" aria-hidden />
            インポートするオーディオをドロップ
          </p>
        </div>
      )}
    </div>
  );
});
PanelAudio.displayName = "PanelAudio";
