"use client";

import type * as React from "react";
import type { MediaItem } from "../../../types";
import { Star } from "lucide-react";
import { memo, useCallback } from "react";
import { PlusIcon, TrashIcon } from "../../../shared/components/icons";
import { MediaThumbnail } from "../../../shared/components/media-thumbnail";
import { PanelHeader } from "../primitives/panel-primitives";

const THUMBNAIL_SIZE = 80;

export type PanelFavoritesProps = {
  media: MediaItem[]
  favoriteMediaIds: string[]
  selectedId: string | null
  onSelect: (item: MediaItem) => void
  onAddToTimeline: (item: MediaItem) => void
  onRemoveFromFavorites: (item: MediaItem) => void
  onRemove?: (item: MediaItem) => void
  onClose: () => void
};

type FavoriteItemProps = {
  item: MediaItem
  isSelected: boolean
  onSelect: (item: MediaItem) => void
  onAddToTimeline: (item: MediaItem) => void
  onRemoveFromFavorites: (item: MediaItem) => void
  onRemove?: (item: MediaItem) => void
  thumbnailSize: number
};

const FavoriteItem = memo(({
  item,
  isSelected,
  onSelect,
  onAddToTimeline,
  onRemoveFromFavorites,
  onRemove,
  thumbnailSize,
}: FavoriteItemProps) => {
  const height = Math.round(thumbnailSize * (9 / 16));

  const handleRemoveFromFavorites = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onRemoveFromFavorites(item);
    },
    [item, onRemoveFromFavorites],
  );

  const handleAddToTimeline = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onAddToTimeline(item);
    },
    [item, onAddToTimeline],
  );

  const handleRemove = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onRemove?.(item);
    },
    [item, onRemove],
  );

  const handleSelect = useCallback(() => {
    onSelect(item);
  }, [item, onSelect]);

  const cardClass = isSelected
    ? "border-(--border-default) bg-(--surface-2) ring-1 ring-(--border-default) ring-inset"
    : "border-transparent bg-transparent hover:border-(--border-default) hover:bg-(--surface-2)";
  const labelClass = isSelected ? "text-white" : "text-(--text-muted) group-hover:text-(--text-secondary)";

  return (
    <div
      className={`group relative flex cursor-pointer gap-3 rounded-lg border p-2 transition-all select-none ${cardClass}`}
      onClick={handleSelect}
    >
      <MediaThumbnail
        item={item}
        width={thumbnailSize}
        height={height}
        playOnHover
        lazy
        className="shrink-0 shadow-sm"
      />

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
            <button
              type="button"
              className="rounded-sm p-1.5 text-amber-500 transition-all hover:bg-amber-500/20 hover:text-amber-400"
              aria-label="お気に入りから外す"
              title="お気に入りから外す"
              onClick={handleRemoveFromFavorites}
            >
              <Star className="size-3.5 fill-current" />
            </button>
            {onRemove && (
              <button
                type="button"
                className="rounded-sm p-1.5 text-(--text-faint) transition-all hover:scale-110 hover:bg-red-900/30 hover:text-red-400"
                aria-label="ライブラリから削除"
                title="ライブラリから削除"
                onClick={handleRemove}
              >
                <TrashIcon className="size-3" />
              </button>
            )}
            <button
              type="button"
              className="rounded-sm bg-(--surface-2) p-1.5 text-(--text-faint) transition-all hover:scale-110 hover:bg-(--accent-primary) hover:text-white"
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
FavoriteItem.displayName = "FavoriteItem";

function FavoritesEmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Star className="size-12 text-amber-500/50" aria-hidden />
      <p className="text-xs font-medium text-(--text-secondary)">お気に入りはまだありません</p>
      <p className="text-xs text-(--text-muted)">
        メディアパネルで
        <br />
        スターをクリックして追加できます
      </p>
    </div>
  );
}

export const PanelFavorites = memo(({
  media,
  favoriteMediaIds,
  selectedId,
  onSelect,
  onAddToTimeline,
  onRemoveFromFavorites,
  onRemove,
  onClose,
}: PanelFavoritesProps) => {
  const favoriteItems = media.filter(m => favoriteMediaIds.includes(m.id));

  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="お気に入り" onClose={onClose} />

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {favoriteItems.length === 0
          ? <FavoritesEmptyState />
          : favoriteItems.map(item => (
              <FavoriteItem
                key={item.id}
                item={item}
                isSelected={selectedId === item.id}
                onSelect={onSelect}
                onAddToTimeline={onAddToTimeline}
                onRemoveFromFavorites={onRemoveFromFavorites}
                onRemove={onRemove}
                thumbnailSize={THUMBNAIL_SIZE}
              />
            ))}
      </div>
    </div>
  );
});
PanelFavorites.displayName = "PanelFavorites";
