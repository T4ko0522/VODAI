"use client";

import type * as React from "react";
import type { MediaItem } from "../../../types";
import { AlertCircle, Film, Frown, Image, ImagePlus, Loader2, Music, RotateCw, Star } from "lucide-react";
import { memo, useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { PlusIcon, TrashIcon } from "../../../shared/components/icons";
import { MediaThumbnail } from "../../../shared/components/media-thumbnail";
import { useDragDrop, useFileInput } from "../hooks/use-file-import";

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
  /** status === "error" のメディアに対する取得再試行。省略時は再試行ボタン非表示 */
  onRetryMedia?: (item: MediaItem) => void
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
  onRetryMedia?: (item: MediaItem) => void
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
  onRetryMedia,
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

  const handleRetry = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onRetryMedia?.(item);
    },
    [item, onRetryMedia],
  );

  const handleSelect = useCallback(() => {
    onSelect(item);
  }, [item, onSelect]);

  const cardClass = isSelected
    ? "border-(--border-default) bg-(--surface-2) ring-1 ring-(--border-default) ring-inset"
    : "border-transparent bg-transparent hover:border-(--border-default) hover:bg-(--surface-2)";
  const labelClass = isSelected ? "text-white" : "text-(--text-muted) group-hover:text-(--text-secondary)";

  const handleDragStart = useCallback((e: React.DragEvent) => {
    e.dataTransfer.setData("application/vnd.vodai.media-id", item.id);
    e.dataTransfer.effectAllowed = "copy";
  }, [item.id]);

  const isUploading = item.status === "uploading" || item.status === "generating";
  const isError = item.status === "error";

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        handleSelect();
      }
    },
    [handleSelect],
  );

  return (
    <div
      role="button"
      tabIndex={isUploading ? -1 : 0}
      aria-pressed={isSelected}
      aria-disabled={isUploading || undefined}
      className={`group relative flex cursor-pointer gap-3 rounded-lg border p-2 transition-all select-none focus-visible:ring-2 focus-visible:ring-(--accent-primary) focus-visible:outline-none ${cardClass} ${isUploading ? "opacity-70" : ""}`}
      onClick={handleSelect}
      onKeyDown={handleKeyDown}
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
        <p className={`truncate text-xs/tight font-medium ${labelClass}`}>
          {item.prompt || (item.type === "audio" ? "Audio Track" : "Untitled Media")}
        </p>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[9px] text-(--text-faint)">
              {item.duration.toFixed(1)}
              s
            </span>
            <span className="rounded-sm border border-(--border-default) bg-(--surface-1) px-1 text-[9px] text-(--text-faint) uppercase">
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
                    : "text-(--text-faint) hover:bg-amber-500/20 hover:text-amber-400"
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
              className="transform rounded-sm p-1.5 text-(--text-faint) transition-all hover:scale-110 hover:bg-red-900/30 hover:text-red-400"
              aria-label="ライブラリから削除"
              title="ライブラリから削除"
              onClick={handleRemove}
            >
              <TrashIcon className="size-3" />
            </button>
            <button
              type="button"
              className="transform rounded-sm bg-(--surface-2) p-1.5 text-(--text-faint) transition-all hover:scale-110 hover:bg-(--accent-primary) hover:text-white"
              aria-label="タイムラインに追加"
              title="タイムラインに追加"
              onClick={handleAddToTimeline}
            >
              <PlusIcon className="size-2.5" />
            </button>
          </div>
        </div>

        {isError && (
          <div className="flex items-center justify-between gap-2">
            {/* リストアイテム内の高密度表示のため text-base まで上げず text-xs に留める */}
            <p className="truncate text-xs text-red-400">
              {item.objectKey ? "メディアの取得に失敗しました" : "アップロードに失敗しました"}
            </p>
            {item.objectKey != null && onRetryMedia != null && (
              <button
                type="button"
                className="flex shrink-0 items-center gap-1 rounded-sm bg-red-950/60 px-1.5 py-1 text-xs text-red-300 transition-colors hover:bg-red-900/60 hover:text-red-200"
                aria-label="メディアの取得を再試行"
                title="メディアの取得を再試行"
                onClick={handleRetry}
              >
                <RotateCw className="size-3" aria-hidden />
                再試行
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
LibraryItem.displayName = "LibraryItem";

type MediaFilterType = "all" | "video" | "image" | "audio" | "favorites";

const MEDIA_FILTERS: { value: MediaFilterType, label: string, icon: React.FC<{ className?: string }> }[] = [
  { value: "all", label: "すべて", icon: ImagePlus },
  { value: "video", label: "動画", icon: Film },
  { value: "image", label: "画像", icon: Image },
  { value: "audio", label: "音声", icon: Music },
  { value: "favorites", label: "お気に入り", icon: Star },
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
      {MEDIA_FILTERS.map(({ value, label, icon: Icon }) => {
        const isActive = activeFilter === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => onFilterChange(value)}
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
              isActive
                ? "bg-(--accent-primary)/20 text-(--accent-primary)"
                : "text-(--text-faint) hover:bg-(--hover-overlay) hover:text-(--text-tertiary)"
            }`}
          >
            <Icon className={`size-3 ${value === "favorites" && isActive ? "fill-current" : ""}`} aria-hidden />
            {label}
          </button>
        );
      })}
    </div>
  );
}

function PanelMediaHeader({
  onImportClick,
  hiddenFileInputAttrs,
  activeFilter,
  onFilterChange,
}: {
  onImportClick: () => void
  hiddenFileInputAttrs: { ref: React.RefObject<HTMLInputElement | null>, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }
  activeFilter: MediaFilterType
  onFilterChange: (filter: MediaFilterType) => void
}) {
  return (
    <div className="shrink-0 border-b border-(--border-default)">
      <div className="flex items-center justify-center p-3">
        <input
          type="file"
          ref={hiddenFileInputAttrs.ref}
          accept="video/*,audio/*,image/*"
          onChange={hiddenFileInputAttrs.onChange}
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
    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-xs text-(--text-faint)">
      <Frown className="size-10 text-(--text-faint)" aria-hidden />
      <p className="text-center text-(--text-muted)">メディアが存在しません</p>
      <p className="text-center text-(--text-muted)">
        デバイスからのドラッグアンドドロップで
        <br />
        メディアをインポートできます
      </p>
      <button
        type="button"
        onClick={onImportClick}
        className="rounded-lg bg-(--hover-overlay) px-4 py-2 font-medium text-(--text-tertiary) transition-colors hover:bg-(--active-overlay) hover:text-white"
      >
        メディアをインポート
      </button>
    </div>
  );
}

export const PanelMedia = memo(({
  media,
  onSelect,
  selectedId,
  onAddToTimeline,
  onImport,
  onRemove,
  favoriteMediaIds,
  onToggleFavorite,
  onRetryMedia,
}: PanelMediaProps) => {
  const [activeFilter, setActiveFilter] = useState<MediaFilterType>("all");
  const { isDragOver, handleDrop, handleDragOver, handleDragLeave } = useDragDrop(onImport);
  const { inputRef, handleChange, trigger } = useFileInput(onImport);

  const filteredMedia = useMemo(() => {
    if (activeFilter === "all")
      return media;
    if (activeFilter === "favorites") {
      const ids = favoriteMediaIds ?? [];
      return media.filter(m => ids.includes(m.id));
    }
    return media.filter(m => m.type === activeFilter);
  }, [media, activeFilter, favoriteMediaIds]);

  return (
    <div
      className={`relative flex h-full flex-col ${isDragOver ? "ring-2 ring-(--accent-primary) ring-inset" : ""}`}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <PanelMediaHeader
        onImportClick={trigger}
        hiddenFileInputAttrs={{ ref: inputRef, onChange: handleChange }}
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
      />

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {media.length === 0
          ? <MediaEmptyState onImportClick={trigger} />
          : filteredMedia.length === 0
            ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-xs text-(--text-faint)">
                  <p className="text-center text-(--text-muted)">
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
                  onRetryMedia={onRetryMedia}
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
