"use client";

import type * as React from "react";
import type { MediaItem } from "../../../types";
import { AlertCircle, Film, Frown, Image, ImagePlus, Loader2, Music, Star } from "lucide-react";
import { memo, useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PlusIcon, TrashIcon } from "../../../shared/components/icons";
import { MediaThumbnail } from "../../../shared/components/media-thumbnail";
import { useMediaWorkspaceSync } from "../hooks/use-media-workspace-sync";

type PanelMediaProps = {
  media: MediaItem[]
  onSelect: (item: MediaItem) => void
  selectedId: string | null
  onAddToTimeline: (item: MediaItem) => void
  onImport: (file: File) => void
  onRemove: (item: MediaItem) => void
  /** お気に入りに登録されているメディアID。省略時はスター非表示 */
  favoriteMediaIds?: string[]
  /** お気に入りのトグル。省略時はスター非表示 */
  onToggleFavorite?: (mediaId: string) => void
};

const THUMBNAIL_SIZE = 80;

type LibraryItemProps = {
  item: MediaItem
  isSelected: boolean
  onSelect: (item: MediaItem) => void
  onAddToTimeline: (item: MediaItem) => void
  onRemove: (item: MediaItem) => void
  thumbnailSize: number
  isFavorite?: boolean
  onToggleFavorite?: (mediaId: string) => void
};

const LibraryItem = memo(({
  item,
  isSelected,
  onSelect,
  onAddToTimeline,
  onRemove,
  thumbnailSize,
  isFavorite,
  onToggleFavorite,
}: LibraryItemProps) => {
  const height = Math.round(thumbnailSize * (9 / 16));

  const handleToggleFavorite = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onToggleFavorite?.(item.id);
    },
    [item.id, onToggleFavorite],
  );

  const handleRemove = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onRemove(item);
    },
    [item, onRemove],
  );

  const handleAddToTimeline = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onAddToTimeline(item);
    },
    [item, onAddToTimeline],
  );

  const handleSelect = useCallback(() => {
    onSelect(item);
  }, [item, onSelect]);

  const cardClass = isSelected
    ? "border-neutral-700 bg-(--surface-2) ring-1 ring-neutral-700 ring-inset"
    : "border-transparent bg-transparent hover:border-(--border-default) hover:bg-(--surface-2)";
  const labelClass = isSelected ? "text-white" : "text-neutral-400 group-hover:text-neutral-200";

  const handleDragStart = useCallback((e: React.DragEvent) => {
    e.dataTransfer.setData("application/vnd.vodai.media-id", item.id);
    e.dataTransfer.effectAllowed = "copy";
  }, [item.id]);

  const isUploading = item.status === "uploading" || item.status === "generating";
  const isError = item.status === "error";

  return (
    <div
      className={`group relative flex cursor-pointer gap-3 rounded-lg border p-2 transition-all select-none ${cardClass} ${isUploading ? "opacity-70" : ""}`}
      onClick={handleSelect}
      draggable={!isUploading}
      onDragStart={handleDragStart}
    >
      <div className="relative shrink-0">
        <MediaThumbnail
          item={item}
          width={thumbnailSize}
          height={height}
          playOnHover
          lazy
          className="shrink-0 shadow-sm"
        />
        {isUploading && (
          <div className="absolute inset-0 flex items-center justify-center rounded-sm bg-black/50">
            <Loader2 className="size-5 animate-spin text-white" />
          </div>
        )}
        {isError && (
          <div className="absolute inset-0 flex items-center justify-center rounded-sm bg-red-950/60">
            <AlertCircle className="size-5 text-red-400" />
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <p className={`truncate text-[11px] leading-tight font-medium ${labelClass}`}>
          {item.prompt || (item.type === "audio" ? "Audio Track" : "Untitled Media")}
        </p>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] text-neutral-600">
              {item.duration.toFixed(1)}
              s
            </span>
            <span className="rounded-sm border border-(--border-default) bg-neutral-900 px-1 text-[9px] text-neutral-600 uppercase">
              {item.type}
            </span>
          </div>

          <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
            {onToggleFavorite != null && (
              <button
                type="button"
                className={`rounded-sm p-1.5 transition-all hover:scale-110 ${
                  isFavorite
                    ? "text-amber-500 hover:bg-amber-500/20 hover:text-amber-400"
                    : "text-neutral-600 hover:bg-amber-500/20 hover:text-amber-400"
                }`}
                aria-label={isFavorite ? "お気に入りから外す" : "お気に入りに追加"}
                title={isFavorite ? "お気に入りから外す" : "お気に入りに追加"}
                onClick={handleToggleFavorite}
              >
                <Star className={`size-3.5 ${isFavorite ? "fill-current" : ""}`} />
              </button>
            )}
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
              onClick={handleAddToTimeline}
            >
              <PlusIcon className="size-2.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
LibraryItem.displayName = "LibraryItem";

function useDragDrop(onImport: (file: File) => void) {
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      const file = e.dataTransfer.files[0];
      if (file) {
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

type MediaFilterType = "all" | "video" | "image" | "audio";

const MEDIA_FILTERS: { value: MediaFilterType, label: string, icon: React.FC<{ className?: string }> }[] = [
  { value: "all", label: "すべて", icon: ImagePlus },
  { value: "video", label: "動画", icon: Film },
  { value: "image", label: "画像", icon: Image },
  { value: "audio", label: "音声", icon: Music },
];

function MediaFilterBar({
  activeFilter,
  onFilterChange,
}: {
  activeFilter: MediaFilterType
  onFilterChange: (filter: MediaFilterType) => void
}) {
  return (
    <div className="flex gap-1 px-3 pt-2 pb-1">
      {MEDIA_FILTERS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => onFilterChange(value)}
          className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
            activeFilter === value
              ? "bg-(--accent-primary)/20 text-(--accent-primary)"
              : "text-neutral-500 hover:bg-(--hover-overlay) hover:text-neutral-300"
          }`}
        >
          <Icon className="size-3" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

function PanelMediaHeader({
  onImportClick,
  fileInputProps,
  activeFilter,
  onFilterChange,
}: {
  onImportClick: () => void
  fileInputProps: { ref: React.RefObject<HTMLInputElement | null>, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }
  activeFilter: MediaFilterType
  onFilterChange: (filter: MediaFilterType) => void
}) {
  return (
    <div className="shrink-0 border-b border-(--border-default)">
      <div className="flex items-center justify-center p-3">
        <input
          type="file"
          ref={fileInputProps.ref}
          accept="video/*,audio/*,image/*"
          onChange={fileInputProps.onChange}
          hidden
          aria-hidden
        />
        <Button
          type="button"
          size="sm"
          onClick={onImportClick}
          className="border-0 bg-[linear-gradient(135deg,var(--accent-primary),var(--accent-secondary))] text-white hover:opacity-90"
        >
          メディアをインポート
        </Button>
      </div>
      <MediaFilterBar activeFilter={activeFilter} onFilterChange={onFilterChange} />
    </div>
  );
}

function MediaEmptyState({ onImportClick }: { onImportClick: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-xs text-neutral-500">
      <Frown className="size-10 text-neutral-500" aria-hidden />
      <p className="text-center text-neutral-400">メディアが存在しません</p>
      <p className="text-center text-neutral-400">
        デバイスからのドラッグアンドドロップで
        <br />
        メディアをインポートできます
      </p>
      <button
        type="button"
        onClick={onImportClick}
        className="rounded-lg bg-(--hover-overlay) px-4 py-2 font-medium text-neutral-300 transition-colors hover:bg-(--active-overlay) hover:text-white"
      >
        メディアをインポート
      </button>
    </div>
  );
}

// useMediaWorkspaceSync は panels/hooks/use-media-workspace-sync.ts に移動

export const PanelMedia = memo(({
  media,
  onSelect,
  selectedId,
  onAddToTimeline,
  onImport,
  onRemove,
  favoriteMediaIds,
  onToggleFavorite,
}: PanelMediaProps) => {
  const [activeFilter, setActiveFilter] = useState<MediaFilterType>("all");
  const syncedImport = useMediaWorkspaceSync(onImport);
  const { isDragOver, handleDrop, handleDragOver, handleDragLeave } = useDragDrop(syncedImport);
  const { inputRef, handleChange, trigger } = useFileInput(syncedImport);

  const filteredMedia = useMemo(() => {
    if (activeFilter === "all")
      return media;
    return media.filter(m => m.type === activeFilter);
  }, [media, activeFilter]);

  return (
    <div
      className={`relative flex h-full flex-col ${isDragOver ? "ring-2 ring-(--accent-primary) ring-inset" : ""}`}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <PanelMediaHeader
        onImportClick={trigger}
        fileInputProps={{ ref: inputRef, onChange: handleChange }}
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
      />

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {media.length === 0
          ? <MediaEmptyState onImportClick={trigger} />
          : filteredMedia.length === 0
            ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-xs text-neutral-500">
                  <p className="text-center text-neutral-400">
                    該当するメディアがありません
                  </p>
                </div>
              )
            : filteredMedia.map(item => (
                <LibraryItem
                  key={item.id}
                  item={item}
                  isSelected={selectedId === item.id}
                  onSelect={onSelect}
                  onAddToTimeline={onAddToTimeline}
                  onRemove={onRemove}
                  thumbnailSize={THUMBNAIL_SIZE}
                  isFavorite={favoriteMediaIds?.includes(item.id)}
                  onToggleFavorite={onToggleFavorite}
                />
              ))}
      </div>

      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-(--accent-primary)/20 backdrop-blur-sm">
          <p className="flex flex-col items-center gap-2 font-medium text-white">
            <ImagePlus className="size-12 shrink-0" aria-hidden />
            インポートするメディアをドロップ
          </p>
        </div>
      )}
    </div>
  );
});
PanelMedia.displayName = "PanelMedia";
