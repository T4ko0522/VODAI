"use client";

import type * as React from "react";

import type { Track } from "../types";
import { memo, useCallback, useState } from "react";
import { GripVerticalIcon, LockIcon, MusicIcon, MuteIcon, PlusIcon, TypeIcon, UnlockIcon, VolumeIcon } from "./icons";

const TRACK_BAR_IDS = Array.from({ length: 10 }, (_, i) => `bar-${i}`);

type TimelineTrackHeadersProps = {
  tracks: Track[]
  hasClips: boolean
  onTrackUpdate: (trackId: string, changes: Partial<Track>) => void
  onAddTrack?: (type: "video" | "audio" | "text") => void
  onReorderTracks?: (trackIds: string[]) => void
};

export const TimelineTrackHeaders = memo(({
  tracks,
  hasClips,
  onTrackUpdate,
  onAddTrack,
  onReorderTracks,
}: TimelineTrackHeadersProps) => {
  const [draggedTrackId, setDraggedTrackId] = useState<string | null>(null);
  const [dragOverTrackId, setDragOverTrackId] = useState<string | null>(null);

  const handleDragStart = useCallback((e: React.DragEvent, trackId: string) => {
    setDraggedTrackId(trackId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", trackId);
  }, []);

  const handleDragOver = useCallback(
    (e: React.DragEvent, trackId: string) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      if (trackId !== draggedTrackId) {
        setDragOverTrackId(trackId);
      }
    },
    [draggedTrackId],
  );

  const handleDragLeave = useCallback(() => {
    setDragOverTrackId(null);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent, targetTrackId: string) => {
      e.preventDefault();
      if (!draggedTrackId || draggedTrackId === targetTrackId || !onReorderTracks) {
        setDraggedTrackId(null);
        setDragOverTrackId(null);
        return;
      }

      const currentOrder = tracks.map(t => t.id);
      const draggedIndex = currentOrder.indexOf(draggedTrackId);
      const targetIndex = currentOrder.indexOf(targetTrackId);

      if (draggedIndex === -1 || targetIndex === -1)
        return;

      const newOrder = [...currentOrder];
      newOrder.splice(draggedIndex, 1);
      newOrder.splice(targetIndex, 0, draggedTrackId);

      onReorderTracks(newOrder);
      setDraggedTrackId(null);
      setDragOverTrackId(null);
    },
    [draggedTrackId, tracks, onReorderTracks],
  );

  const handleDragEnd = useCallback(() => {
    setDraggedTrackId(null);
    setDragOverTrackId(null);
  }, []);

  if (!hasClips) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-3">
        {onAddTrack && (
          <div className="flex w-full flex-col gap-1">
            <button
              onClick={() => onAddTrack("video")}
              className="flex w-full items-center justify-center gap-2 rounded-sm border border-(--border-default) py-1.5 text-[10px] text-(--text-tertiary) transition-colors hover:bg-(--surface-3) hover:text-(--text-secondary)"
            >
              <PlusIcon className="size-3" />
              {" "}
              Video
            </button>
            <button
              onClick={() => onAddTrack("audio")}
              className="flex w-full items-center justify-center gap-2 rounded-sm border border-(--border-default) py-1.5 text-[10px] text-(--text-tertiary) transition-colors hover:bg-(--surface-3) hover:text-(--text-secondary)"
            >
              <PlusIcon className="size-3" />
              {" "}
              Audio
            </button>
            <button
              onClick={() => onAddTrack("text")}
              className="flex w-full items-center justify-center gap-2 rounded-sm border border-(--border-default) py-1.5 text-[10px] text-(--text-tertiary) transition-colors hover:bg-(--surface-3) hover:text-(--text-secondary)"
            >
              <PlusIcon className="size-3" />
              {" "}
              Text
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {tracks.map((track) => {
        const isAudio = track.type === "audio";
        const isText = track.type === "text";
        const trackHeight = isAudio ? "h-16" : isText ? "h-12" : "h-24";
        const isDragging = draggedTrackId === track.id;
        const isDragOver = dragOverTrackId === track.id;

        return (
          <div
            key={track.id}
            draggable
            onDragStart={e => handleDragStart(e, track.id)}
            onDragOver={e => handleDragOver(e, track.id)}
            onDragLeave={handleDragLeave}
            onDrop={e => handleDrop(e, track.id)}
            onDragEnd={handleDragEnd}
            className={`${trackHeight} group/header relative flex shrink-0 flex-col gap-1 border-b border-(--border-subtle) bg-(--surface-0) px-3 py-2 transition-all
              ${isDragging ? "opacity-50" : ""}
              ${isDragOver ? "border-t-2 border-t-(--accent-primary)" : ""}
            `}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <div className="cursor-grab text-(--text-muted) opacity-0 transition-opacity group-hover/header:opacity-100 hover:text-(--text-secondary) active:cursor-grabbing">
                  <GripVerticalIcon className="size-3" />
                </div>
                {isAudio
                  ? (
                      <MusicIcon className="size-3 text-emerald-500" />
                    )
                  : isText
                    ? (
                        <TypeIcon className="size-3 text-purple-500" />
                      )
                    : null}
                <span
                  className="truncate text-[11px] font-semibold tracking-wider text-(--text-secondary) uppercase"
                  title={track.name}
                >
                  {track.name}
                </span>
              </div>
              <div className="flex items-center gap-1 opacity-0 transition-opacity group-hover/header:opacity-100">
                <button
                  onClick={() => onTrackUpdate(track.id, { isLocked: !track.isLocked })}
                  className={`rounded-sm p-1 hover:bg-(--surface-3) ${track.isLocked ? "text-amber-500" : "text-(--text-muted)"}`}
                >
                  {track.isLocked ? <LockIcon className="size-3" /> : <UnlockIcon className="size-3" />}
                </button>
                <button
                  onClick={() => onTrackUpdate(track.id, { isMuted: !track.isMuted })}
                  className={`rounded-sm p-1 hover:bg-(--surface-3) ${track.isMuted ? "text-red-400" : "text-(--text-muted)"}`}
                >
                  <MuteIcon className="size-3" />
                </button>
              </div>
            </div>

            <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden rounded-sm border border-(--border-subtle) bg-(--surface-1)">
              {isAudio
                ? (
                    <div
                      className={`flex size-full flex-col items-center justify-center gap-1 px-2 transition-opacity ${
                        track.isMuted ? "opacity-30" : "opacity-100"
                      }`}
                    >
                      <div className="flex w-full items-center gap-2">
                        <VolumeIcon className="size-3 text-(--text-tertiary)" />
                        <input
                          type="range"
                          min="0"
                          max="1"
                          step="0.01"
                          value={track.volume ?? 1}
                          disabled={track.isLocked}
                          onChange={e => onTrackUpdate(track.id, { volume: Number.parseFloat(e.target.value) })}
                          className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-(--surface-3) focus:outline-none [&::-webkit-slider-thumb]:size-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-emerald-500"
                        />
                      </div>
                    </div>
                  )
                : isText
                  ? (
                      <div className={`text-[10px] text-purple-400/60 ${track.isMuted ? "opacity-30" : ""}`}>Text Layer</div>
                    )
                  : (
                      <div className={`flex h-3 items-end gap-0.5 ${track.isMuted ? "opacity-10" : "opacity-20"}`}>
                        {TRACK_BAR_IDS.map(id => (
                          <div
                            key={id}
                            className="w-1 bg-(--text-secondary)"
                            style={{ height: `${Math.random() * 100}%` }}
                          />
                        ))}
                      </div>
                    )}
              {track.isLocked && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/40 backdrop-blur-[1px]">
                  <LockIcon className="size-4 text-(--text-tertiary)" />
                </div>
              )}
            </div>
          </div>
        );
      })}

      {/* Spacer */}
      <div className="h-20 shrink-0" />
    </>
  );
});
