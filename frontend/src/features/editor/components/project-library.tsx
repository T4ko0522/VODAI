"use client";

import type * as React from "react";
import type { MediaItem } from "../types";
import { memo, useCallback, useRef, useState } from "react";
import { PanelLeftClose, TrashIcon } from "./icons";
import { MediaThumbnail } from "./media-thumbnail";

type ProjectLibraryProps = {
  media: MediaItem[]
  onSelect: (item: MediaItem) => void
  selectedId: string | null
  onAddToTimeline: (item: MediaItem) => void
  onImport: (file: File) => void
  onRemove: (item: MediaItem) => void
  onClose: () => void
};

type LibraryItemProps = {
  item: MediaItem
  isSelected: boolean
  onSelect: () => void
  onAddToTimeline: (e: React.MouseEvent) => void
  onRemove: (e: React.MouseEvent) => void
  thumbnailSize: number
};

const LibraryItem = memo(({
  item,
  isSelected,
  onSelect,
  onAddToTimeline,
  onRemove,
  thumbnailSize,
}: LibraryItemProps) => {
  const height = Math.round(thumbnailSize * (9 / 16));

  const handleRemove = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onRemove(e);
    },
    [onRemove],
  );

  const handleAddToTimeline = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onAddToTimeline(e);
    },
    [onAddToTimeline],
  );

  return (
    <div
      className={`group relative flex cursor-pointer gap-3 rounded-lg border p-2 transition-all select-none ${
        isSelected
          ? "border-neutral-700 bg-(--surface-2) ring-1 ring-neutral-700 ring-inset"
          : "border-transparent bg-transparent hover:border-(--border-default) hover:bg-(--surface-2)"
      }`}
      onClick={onSelect}
    >
      <MediaThumbnail
        item={item}
        width={thumbnailSize}
        height={height}
        playOnHover
        lazy
        className="shrink-0 shadow-sm"
      />

      {/* Info */}
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <p
          className={`truncate text-[11px] leading-tight font-medium ${
            isSelected ? "text-white" : "text-neutral-400 group-hover:text-neutral-200"
          }`}
        >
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
            <button
              className="transform rounded-sm p-1.5 text-neutral-600 transition-all hover:scale-110 hover:bg-red-900/30 hover:text-red-400"
              title="Remove from Library"
              onClick={handleRemove}
            >
              <TrashIcon className="size-3" />
            </button>
            <button
              className="transform rounded-sm bg-neutral-800 p-1.5 text-neutral-500 transition-all hover:scale-110 hover:bg-(--accent-primary) hover:text-white"
              title="Add to Timeline"
              onClick={handleAddToTimeline}
            >
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="10"
                height="10"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});

export const ProjectLibrary = memo(({
  media,
  onSelect,
  selectedId,
  onAddToTimeline,
  onImport,
  onRemove,
  onClose,
}: ProjectLibraryProps) => {
  const [thumbnailSize, setThumbnailSize] = useState(80);
  const [filter, setFilter] = useState<"all" | "video" | "image" | "audio">("all");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const filteredMedia = media.filter(item => filter === "all" || item.type === filter);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragOver(false);
      const file = e.dataTransfer.files[0];
      if (file)
        onImport(file);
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

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file)
        onImport(file);
    },
    [onImport],
  );

  return (
    <div
      className={`relative flex h-full flex-col ${isDragOver ? "ring-2 ring-(--accent-primary) ring-inset" : ""}`}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-(--border-default) p-3">
        <span className="text-sm font-medium text-white">Project Media</span>
        <button
          onClick={onClose}
          className="rounded-lg p-1.5 text-neutral-500 transition-colors hover:bg-(--hover-overlay) hover:text-white"
        >
          <PanelLeftClose className="size-4" />
        </button>
      </div>

      <div className="flex shrink-0 gap-1.5 border-b border-(--border-default) px-3 py-2.5">
        {(["all", "video", "image", "audio"] as const).map(f => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1.5 text-[11px] font-medium transition-all ${
              filter === f ? "bg-white text-black" : "text-neutral-500 hover:bg-(--hover-overlay) hover:text-white"
            }`}
          >
            {f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {filteredMedia.length === 0
          ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-xs text-neutral-500">
                <p className="text-neutral-400">No media yet</p>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg bg-(--hover-overlay) px-4 py-2 font-medium text-neutral-300 transition-colors hover:bg-(--active-overlay) hover:text-white"
                >
                  Import Media
                </button>
              </div>
            )
          : (
              filteredMedia.map(item => (
                <LibraryItem
                  key={item.id}
                  item={item}
                  isSelected={selectedId === item.id}
                  onSelect={() => onSelect(item)}
                  onAddToTimeline={(e) => {
                    e.stopPropagation();
                    onAddToTimeline(item);
                  }}
                  onRemove={(e) => {
                    e.stopPropagation();
                    onRemove(item);
                  }}
                  thumbnailSize={thumbnailSize}
                />
              ))
            )}
      </div>

      <div className="flex shrink-0 items-center justify-between border-t border-(--border-default) p-2.5">
        <input type="file" ref={fileInputRef} accept="video/*,audio/*,image/*" onChange={handleFileChange} hidden />
        <button
          onClick={() => fileInputRef.current?.click()}
          className="rounded-lg bg-(--hover-overlay) px-3 py-1.5 text-[11px] font-medium text-neutral-400 transition-colors hover:bg-(--active-overlay) hover:text-white"
        >
          + Import
        </button>
        <input
          type="range"
          min="60"
          max="120"
          value={thumbnailSize}
          onChange={e => setThumbnailSize(Number.parseInt(e.target.value))}
          className="h-1 w-20 cursor-pointer appearance-none rounded-full bg-neutral-700 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-(--accent-primary)"
        />
      </div>

      {isDragOver && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-(--accent-primary)/20 backdrop-blur-sm">
          <p className="font-medium text-white">Drop to import</p>
        </div>
      )}
    </div>
  );
});
