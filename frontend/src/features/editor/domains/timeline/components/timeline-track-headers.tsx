"use client";

import type * as React from "react";

import type { Track } from "../../../types";
import { memo, useCallback, useState } from "react";
import { GripVerticalIcon, LockIcon, MuteIcon, PlusIcon, UnlockIcon, VolumeIcon } from "../../../shared/components/icons";

type TimelineTrackHeadersProps = {
  tracks: Track[]
  hasClips: boolean
  onTrackUpdate: (trackId: string, changes: Partial<Track>) => void
  onAddTrack?: () => string | void
  onReorderTracks?: (trackIds: string[]) => void
};

/** Premiere-style track label: V1, V2, V3... */
function getTrackLabel(index: number): string {
  return `V${index + 1}`;
}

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
          <button
            onClick={() => onAddTrack()}
            className="flex w-full items-center justify-center gap-2 rounded-sm border border-neutral-700 py-1.5 text-[10px] text-neutral-500 transition-colors hover:bg-neutral-800 hover:text-neutral-300"
          >
            <PlusIcon className="size-3" />
            Add Track
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      {tracks.map((track, index) => {
        const isDragging = draggedTrackId === track.id;
        const isDragOver = dragOverTrackId === track.id;
        const label = getTrackLabel(index);

        return (
          <div
            key={track.id}
            draggable
            onDragStart={e => handleDragStart(e, track.id)}
            onDragOver={e => handleDragOver(e, track.id)}
            onDragLeave={handleDragLeave}
            onDrop={e => handleDrop(e, track.id)}
            onDragEnd={handleDragEnd}
            className={`group/header relative flex h-20 shrink-0 flex-col border-b border-neutral-800 bg-neutral-950 transition-all
              ${isDragging ? "opacity-50" : ""}
              ${isDragOver ? "border-t-2 border-t-blue-500" : ""}
            `}
          >
            {/* Top row: label + controls */}
            <div className="flex h-7 shrink-0 items-center justify-between px-2">
              <div className="flex items-center gap-1.5">
                <div className="cursor-grab text-neutral-600 opacity-0 transition-opacity group-hover/header:opacity-100 active:cursor-grabbing">
                  <GripVerticalIcon className="size-3" />
                </div>
                {/* Premiere-style: bold track label like V1, V2 */}
                <span className="font-mono text-[11px] font-bold text-neutral-400">
                  {label}
                </span>
              </div>

              {/* Mute / Lock — always visible like Premiere */}
              <div className="flex items-center gap-0.5">
                <button
                  onClick={() => onTrackUpdate(track.id, { isMuted: !track.isMuted })}
                  className={`rounded-sm p-1 transition-colors hover:bg-neutral-800 ${track.isMuted ? "text-red-400" : "text-neutral-600 hover:text-neutral-400"}`}
                  title={track.isMuted ? "Unmute" : "Mute"}
                >
                  <MuteIcon className="size-3" />
                </button>
                <button
                  onClick={() => onTrackUpdate(track.id, { isLocked: !track.isLocked })}
                  className={`rounded-sm p-1 transition-colors hover:bg-neutral-800 ${track.isLocked ? "text-amber-500" : "text-neutral-600 hover:text-neutral-400"}`}
                  title={track.isLocked ? "Unlock" : "Lock"}
                >
                  {track.isLocked ? <LockIcon className="size-3" /> : <UnlockIcon className="size-3" />}
                </button>
              </div>
            </div>

            {/* Volume slider area */}
            <div className="flex flex-1 items-center px-2">
              <div
                className={`flex w-full items-center gap-1.5 transition-opacity ${
                  track.isMuted ? "opacity-30" : "opacity-100"
                }`}
              >
                <VolumeIcon className="size-3 shrink-0 text-neutral-600" />
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={track.volume ?? 1}
                  disabled={track.isLocked}
                  onChange={e => onTrackUpdate(track.id, { volume: Number.parseFloat(e.target.value) })}
                  className="h-[3px] w-full cursor-pointer appearance-none rounded-full bg-neutral-700 focus:outline-none [&::-webkit-slider-thumb]:size-2.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-neutral-400 [&::-webkit-slider-thumb]:transition-colors [&::-webkit-slider-thumb]:hover:bg-white"
                />
              </div>

              {/* Lock overlay */}
              {track.isLocked && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/30 backdrop-blur-[1px]">
                  <LockIcon className="size-4 text-neutral-500" />
                </div>
              )}
            </div>
          </div>
        );
      })}

      {/* Empty track rows up to V50 */}
      {Array.from({ length: Math.max(0, 50 - tracks.length) }, (_, i) => {
        const idx = tracks.length + i;
        return (
          <div
            key={`empty-${idx}`}
            className="flex h-20 shrink-0 items-center border-b border-neutral-800/40 bg-neutral-950 px-2"
          >
            <span className="font-mono text-[11px] font-bold text-neutral-700">
              {getTrackLabel(idx)}
            </span>
          </div>
        );
      })}
    </>
  );
});
