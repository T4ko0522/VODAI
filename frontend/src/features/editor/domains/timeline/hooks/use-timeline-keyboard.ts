"use client";

import type { TimelineClip, Track } from "../../../types";
import { useCallback, useEffect, useRef } from "react";

type UseTimelineKeyboardOptions = {
  clips: TimelineClip[]
  tracks: Track[]
  selectedClipIds: string[]
  currentTime: number
  duration: number
  onSelectClips: (clipIds: string[]) => void
  onDeleteClip: (clipIds: string[]) => void
  onDuplicateClip: (clipIds: string[]) => void
  onClipUpdate: (clipId: string, changes: Partial<TimelineClip>) => void
  onSeek: (time: number) => void
  onTogglePlayback: () => void
  onStop?: () => void
  onUndo?: () => void
  onRedo?: () => void
  onCopy?: () => void
  onCut?: () => void
  onPaste?: (atTime: number) => void
  onSplitAtPlayhead?: () => void
  onToggleRazorTool?: () => void
  onShowShortcuts?: () => void
};

function shouldIgnoreGlobalShortcut(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement))
    return false;

  if (
    target instanceof HTMLInputElement
    || target instanceof HTMLTextAreaElement
    || target instanceof HTMLSelectElement
    || target.isContentEditable
    || target.closest("input,textarea,select,[contenteditable]")
  ) {
    return true;
  }

  if (target.closest("[data-timeline-clip]"))
    return false;

  const delegatesActivation = !!target.closest(
    "a[href],button,[role='button'],[role='menuitem'],[role='option'],[role='tab']",
  );

  return delegatesActivation && (key === " " || key === "enter");
}

export function useTimelineKeyboard({
  clips,
  tracks,
  selectedClipIds,
  currentTime,
  duration,
  onSelectClips,
  onDeleteClip,
  onDuplicateClip,
  onClipUpdate,
  onSeek,
  onTogglePlayback,
  onStop,
  onUndo,
  onRedo,
  onCopy,
  onCut,
  onPaste,
  onSplitAtPlayhead,
  onToggleRazorTool,
  onShowShortcuts,
}: UseTimelineKeyboardOptions) {
  // Use refs to avoid stale closures
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const selectedRef = useRef(selectedClipIds);
  selectedRef.current = selectedClipIds;
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  // Find adjacent clip for navigation
  const findAdjacentClip = useCallback(
    (direction: "left" | "right" | "up" | "down"): string | null => {
      const selected = selectedRef.current;
      const allClips = clipsRef.current;

      if (selected.length === 0) {
        // No selection - select first clip by start time
        if (allClips.length > 0) {
          const sorted = [...allClips].sort((a, b) => a.start - b.start);
          return sorted[0]?.id ?? null;
        }
        return null;
      }

      const currentClip = allClips.find(c => c.id === selected[0]);
      if (!currentClip)
        return null;

      const currentTrackIndex = tracks.findIndex(t => t.id === currentClip.trackId);

      if (direction === "left" || direction === "right") {
        // Find clips on same track
        const trackClips = allClips.filter(c => c.trackId === currentClip.trackId).sort((a, b) => a.start - b.start);

        const currentIndex = trackClips.findIndex(c => c.id === currentClip.id);
        const nextIndex = direction === "left" ? currentIndex - 1 : currentIndex + 1;

        if (nextIndex >= 0 && nextIndex < trackClips.length) {
          return trackClips[nextIndex]?.id ?? null;
        }
      }
      else {
        // Up/Down - find clip on adjacent track at similar position
        const nextTrackIndex = direction === "up" ? currentTrackIndex - 1 : currentTrackIndex + 1;

        if (nextTrackIndex >= 0 && nextTrackIndex < tracks.length) {
          const nextTrack = tracks[nextTrackIndex];
          if (!nextTrack)
            return null;
          const trackClips = allClips.filter(c => c.trackId === nextTrack.id);

          // Find clip that overlaps with current clip's position
          const overlapping = trackClips.find(
            c => c.start <= currentClip.start + currentClip.duration / 2 && c.start + c.duration >= currentClip.start,
          );

          if (overlapping)
            return overlapping.id;

          // If no overlap, find nearest clip
          if (trackClips.length > 0) {
            const nearest = trackClips.reduce((prev, curr) => {
              const prevDist = Math.abs(prev.start - currentClip.start);
              const currDist = Math.abs(curr.start - currentClip.start);
              return currDist < prevDist ? curr : prev;
            });
            return nearest.id;
          }
        }
      }

      return null;
    },
    [tracks],
  );

  // Nudge clip position
  const nudgeClip = useCallback(
    (direction: "left" | "right", large: boolean) => {
      const selected = selectedRef.current;
      const allClips = clipsRef.current;

      if (selected.length === 0)
        return;

      const amount = large ? 1 : 0.1; // 1 second or 0.1 second

      selected.forEach((clipId) => {
        const clip = allClips.find(c => c.id === clipId);
        if (!clip)
          return;

        const newStart = direction === "left" ? Math.max(0, clip.start - amount) : clip.start + amount;

        onClipUpdate(clipId, { start: newStart });
      });
    },
    [onClipUpdate],
  );

  // Seek playhead
  const seekPlayhead = useCallback(
    (direction: "left" | "right", large: boolean) => {
      const amount = large ? 5 : 1; // 5 seconds or 1 second
      const newTime
        = direction === "left"
          ? Math.max(0, currentTimeRef.current - amount)
          : Math.min(duration, currentTimeRef.current + amount);
      onSeek(newTime);
    },
    [duration, onSeek],
  );

  // Main keyboard handler
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const { key, shiftKey, metaKey, ctrlKey, altKey } = e;
      const normalizedKey = key.toLowerCase();
      const cmdOrCtrl = metaKey || ctrlKey;

      if (e.isComposing)
        return;

      if (cmdOrCtrl && normalizedKey === "s") {
        e.preventDefault();
        return;
      }

      if (document.querySelector("[role='dialog'], [role='alertdialog']"))
        return;

      if (shouldIgnoreGlobalShortcut(e.target, normalizedKey))
        return;

      switch (normalizedKey) {
        // Playback
        case " ":
        case "enter":
          if (e.repeat)
            return;
          e.preventDefault();
          onTogglePlayback();
          break;

        case "k":
          if (!cmdOrCtrl && !altKey && !shiftKey) {
            e.preventDefault();
            onStop?.();
          }
          break;

        // Navigation with arrow keys
        case "arrowleft":
          e.preventDefault();
          if (altKey && selectedRef.current.length > 0) {
            // Alt+Arrow: nudge clip
            nudgeClip("left", shiftKey);
          }
          else if (selectedRef.current.length > 0 && !cmdOrCtrl) {
            // Arrow: navigate clips
            const nextClip = findAdjacentClip("left");
            if (nextClip) {
              onSelectClips(shiftKey ? [...selectedRef.current, nextClip] : [nextClip]);
            }
          }
          else {
            // Seek playhead
            seekPlayhead("left", shiftKey);
          }
          break;

        case "arrowright":
          e.preventDefault();
          if (altKey && selectedRef.current.length > 0) {
            nudgeClip("right", shiftKey);
          }
          else if (selectedRef.current.length > 0 && !cmdOrCtrl) {
            const nextClip = findAdjacentClip("right");
            if (nextClip) {
              onSelectClips(shiftKey ? [...selectedRef.current, nextClip] : [nextClip]);
            }
          }
          else {
            seekPlayhead("right", shiftKey);
          }
          break;

        case "arrowup":
          e.preventDefault();
          if (selectedRef.current.length > 0) {
            const nextClip = findAdjacentClip("up");
            if (nextClip) {
              onSelectClips(shiftKey ? [...selectedRef.current, nextClip] : [nextClip]);
            }
          }
          break;

        case "arrowdown":
          e.preventDefault();
          if (selectedRef.current.length > 0) {
            const nextClip = findAdjacentClip("down");
            if (nextClip) {
              onSelectClips(shiftKey ? [...selectedRef.current, nextClip] : [nextClip]);
            }
          }
          break;

        // Delete
        case "delete":
        case "backspace":
          if (selectedRef.current.length > 0) {
            e.preventDefault();
            onDeleteClip(selectedRef.current);
          }
          break;

        // Select all
        case "a":
          if (cmdOrCtrl) {
            e.preventDefault();
            onSelectClips(clipsRef.current.map(c => c.id));
          }
          break;

        // Duplicate
        case "d":
          if (cmdOrCtrl && selectedRef.current.length > 0) {
            e.preventDefault();
            onDuplicateClip(selectedRef.current);
          }
          break;

        // Copy/Cut/Paste
        case "c":
          if (cmdOrCtrl) {
            e.preventDefault();
            onCopy?.();
          }
          else if (!altKey && !shiftKey) {
            e.preventDefault();
            onToggleRazorTool?.();
          }
          break;

        case "x":
          if (cmdOrCtrl) {
            e.preventDefault();
            onCut?.();
          }
          break;

        case "v":
          if (cmdOrCtrl) {
            e.preventDefault();
            onPaste?.(currentTimeRef.current);
          }
          break;

        case "s":
          if (!cmdOrCtrl && !altKey && !shiftKey) {
            e.preventDefault();
            onSplitAtPlayhead?.();
          }
          break;

        // Undo/Redo
        case "z":
          if (cmdOrCtrl) {
            e.preventDefault();
            if (shiftKey) {
              onRedo?.();
            }
            else {
              onUndo?.();
            }
          }
          break;

        case "y":
          if (cmdOrCtrl) {
            e.preventDefault();
            onRedo?.();
          }
          break;

        case "?":
          if (e.repeat || cmdOrCtrl || altKey)
            return;
          e.preventDefault();
          onShowShortcuts?.();
          break;

        // Deselect
        case "escape":
          if (selectedRef.current.length > 0) {
            e.preventDefault();
            onSelectClips([]);
          }
          break;

        // Home/End - jump to start/end
        case "home":
          e.preventDefault();
          onSeek(0);
          break;

        case "end":
          e.preventDefault();
          onSeek(duration);
          break;
      }
    },
    [
      findAdjacentClip,
      nudgeClip,
      seekPlayhead,
      onSelectClips,
      onDeleteClip,
      onDuplicateClip,
      onCopy,
      onCut,
      onPaste,
      onTogglePlayback,
      onStop,
      onSplitAtPlayhead,
      onToggleRazorTool,
      onSeek,
      onUndo,
      onRedo,
      onShowShortcuts,
      duration,
    ],
  );

  // Attach keyboard listener
  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  return {
    findAdjacentClip,
    nudgeClip,
    seekPlayhead,
  };
}
