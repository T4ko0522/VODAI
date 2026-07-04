"use client";

import type { MediaItem, TimelineClip, Track } from "../../../types";
import { memo } from "react";
import { CopyIcon, DownloadIcon, LayoutIcon, MusicIcon, SplitIcon, TrashIcon } from "../../../shared/components/icons";

type TimelineContextMenuProps = {
  x: number
  y: number
  clipId: string
  clips: TimelineClip[]
  tracks: Track[]
  mediaMap: Record<string, MediaItem>
  currentTime: number
  selectedClipIds: string[]
  onSplitClip: (clipId: string, time: number) => void
  onDuplicateClip: (clipIds: string[]) => void
  onDetachAudio: (clipId: string) => void
  onRippleDeleteClip: (clipIds: string[]) => void
  onDeleteClip: (clipIds: string[]) => void
  onExportAudio?: (clipIds: string[]) => void
  onClose: () => void
};

export const TimelineContextMenu = memo(({
  x,
  y,
  clipId,
  clips,
  tracks: _tracks,
  mediaMap,
  currentTime,
  selectedClipIds,
  onSplitClip,
  onDuplicateClip,
  onDetachAudio,
  onRippleDeleteClip,
  onDeleteClip,
  onExportAudio,
  onClose,
}: TimelineContextMenuProps) => {
  const clip = clips.find(c => c.id === clipId);
  const media = clip ? mediaMap[clip.mediaId] : null;
  const canDetachAudio = clip && !clip.isAudioDetached && media?.type === "video";
  const isAudioClip = media?.type === "audio";

  const selectedAudioClipIds = selectedClipIds.filter((id) => {
    const c = clips.find(clip => clip.id === id);
    if (!c)
      return false;
    return mediaMap[c.mediaId]?.type === "audio";
  });

  // Include current clip if it's an audio clip and not already selected
  const audioClipsToExport
    = isAudioClip && !selectedAudioClipIds.includes(clipId)
      ? [...selectedAudioClipIds, clipId]
      : selectedAudioClipIds.length > 0
        ? selectedAudioClipIds
        : isAudioClip
          ? [clipId]
          : [];

  const hasMultipleAudioClips = audioClipsToExport.length > 1;

  return (
    <div
      className="fixed z-100 w-48 animate-in rounded-sm border border-(--border-default) bg-(--surface-1) py-1 shadow-2xl duration-75 zoom-in-95 fade-in"
      style={{ left: x, top: y }}
      onClick={e => e.stopPropagation()}
    >
      <div className="mb-1 border-b border-(--border-default)/60 px-3 py-1.5 text-xs font-bold tracking-wider text-(--text-faint) uppercase">
        Clip Actions
      </div>

      <button
        type="button"
        onClick={() => {
          onSplitClip(clipId, currentTime);
          onClose();
        }}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-(--text-secondary) hover:bg-(--surface-2)"
      >
        <SplitIcon className="size-3.5 text-(--text-faint)" />
        {" "}
        Split at Playhead
      </button>

      <button
        type="button"
        onClick={() => {
          onDuplicateClip([clipId]);
          onClose();
        }}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-(--text-secondary) hover:bg-(--surface-2)"
      >
        <CopyIcon className="size-3.5 text-(--text-faint)" />
        {" "}
        Duplicate
      </button>

      {canDetachAudio && (
        <button
          type="button"
          onClick={() => {
            onDetachAudio(clipId);
            onClose();
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-(--text-secondary) hover:bg-(--surface-2)"
        >
          <MusicIcon className="size-3.5 text-(--text-faint)" />
          {" "}
          Detach Audio
        </button>
      )}

      {audioClipsToExport.length > 0 && onExportAudio && (
        <button
          type="button"
          onClick={() => {
            onExportAudio(audioClipsToExport);
            onClose();
          }}
          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-(--text-secondary) hover:bg-(--surface-2)"
        >
          <DownloadIcon className="size-3.5 text-(--text-faint)" />
          {hasMultipleAudioClips ? `Export ${audioClipsToExport.length} Audio Clips` : "Export Audio"}
        </button>
      )}

      <div className="my-1 h-px bg-(--surface-3)/60" />

      <button
        type="button"
        onClick={() => {
          onRippleDeleteClip([clipId]);
          onClose();
        }}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-amber-400 hover:bg-(--surface-2)"
      >
        <LayoutIcon className="size-3.5 text-amber-600" />
        {" "}
        Ripple Delete
      </button>

      <button
        type="button"
        onClick={() => {
          onDeleteClip([clipId]);
          onClose();
        }}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-red-400 hover:bg-(--surface-2)"
      >
        <TrashIcon className="size-3.5 text-red-500" />
        {" "}
        Delete
      </button>
    </div>
  );
});
