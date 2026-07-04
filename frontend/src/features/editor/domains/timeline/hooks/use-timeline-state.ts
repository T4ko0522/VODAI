"use client";

import type * as React from "react";

import type { MediaItem, StoryboardPanel, TextOverlayStyle, TimelineClip, Track } from "../../../types";
import type { TimelineClipsDiff } from "../state/timeline-history";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  applyRedoTimelineClipsDiff,
  applyUndoTimelineClipsDiff,
  buildTimelineClipsDiff,
} from "../state/timeline-history";
import { getDefaultTrackIdForMediaItem } from "../utils/timeline-tracks";
import { useBlobUrlLifecycle } from "./use-blob-url-lifecycle";

const MAX_HISTORY_SIZE = 100;

const MAX_TRACKS = 50;

/**
 * 初期トラック一式を生成する。useTimelineState の初期値のほか、
 * プロジェクト切替時のリセット (editor.tsx) でも使う。
 */
export function createInitialTracks(): Track[] {
  return Array.from({ length: MAX_TRACKS }, (_, i) => ({
    id: `v${i + 1}`,
    name: `Track ${i + 1}`,
    volume: 1,
    order: i,
  }));
}

const INITIAL_TRACKS: Track[] = createInitialTracks();

export type UseTimelineStateOptions = {
  initialMedia?: MediaItem[]
  initialClips?: TimelineClip[]
  initialStoryboard?: StoryboardPanel[]
  onPreviewStale?: () => void
};

export type TimelineClipUpdateOptions = {
  resolveOverlaps?: boolean
};

export type UseTimelineStateResult = {
  // Media
  media: MediaItem[]
  setMedia: React.Dispatch<React.SetStateAction<MediaItem[]>>
  mediaMap: Record<string, MediaItem>

  // Tracks
  tracks: Track[]
  setTracks: React.Dispatch<React.SetStateAction<Track[]>>

  // Clips
  timelineClips: TimelineClip[]
  setTimelineClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>

  // Selection
  selectedClipIds: string[]
  setSelectedClipIds: React.Dispatch<React.SetStateAction<string[]>>
  selectionBounds: { start: number, end: number } | null

  // Tool
  tool: "select" | "razor"
  setTool: React.Dispatch<React.SetStateAction<"select" | "razor">>

  // Zoom
  zoomLevel: number
  setZoomLevel: React.Dispatch<React.SetStateAction<number>>

  // Derived values
  contentDuration: number
  timelineDuration: number

  // History
  history: TimelineClipsDiff[]
  future: TimelineClipsDiff[]
  pushToHistory: () => void
  undo: () => void
  redo: () => void
  commitTimelineChange: (updater: (prev: TimelineClip[]) => TimelineClip[]) => void

  // Handlers
  handleClipUpdate: (id: string, chg: Partial<TimelineClip>, opts?: TimelineClipUpdateOptions) => void
  handleTrackUpdate: (id: string, chg: Partial<Track>) => void
  handleReorderTracks: (trackIds: string[]) => void
  handleSelectClips: (ids: string[]) => void
  handleZoomChange: (zoom: number) => void
  handleAddToTimeline: (item: MediaItem) => void
  handleAddToTimelineAt: (item: MediaItem, trackId: string, start: number) => void
  isMediaUsedInTimeline: (mediaId: string) => boolean
  handleRemoveMedia: (item: MediaItem) => void
  handleSplitClip: (clipId: string, splitTime: number) => void
  handleDetachAudio: (clipId: string) => void
  handleDeleteClip: (clipIds: string[]) => void
  handleRippleDeleteClip: (clipIds: string[]) => void
  handleDuplicateClip: (clipIds: string[]) => void
  handleCopySelectedClips: () => boolean
  handleCutSelectedClips: () => void
  handlePasteClipboard: (atTime: number) => void
  handleAddTextClip: (trackId: string, start: number, initialOverlay?: Partial<TextOverlayStyle>) => void
  handleOverwriteClips: (movedClipIds: string[]) => void
  beginDragSnapshot: () => void
  commitDragSnapshot: () => void
  onToolChange: (newTool: "select" | "razor") => void
};

/**
 * Resolve overlapping clips on each track by pushing later clips to the right.
 * Clips are processed per-track in start-time order.
 * The `priorityIds` set marks clips that should NOT be moved (they were just placed/moved).
 */
function resolveTrackOverlaps(clips: TimelineClip[], priorityIds: ReadonlySet<string> = new Set()): TimelineClip[] {
  const byTrack = new Map<string, TimelineClip[]>();
  for (const c of clips) {
    const arr = byTrack.get(c.trackId) ?? [];
    arr.push(c);
    byTrack.set(c.trackId, arr);
  }

  const result = new Map<string, TimelineClip>();
  for (const c of clips) result.set(c.id, c);

  for (const trackClips of byTrack.values()) {
    // Sort: priority clips first (so they anchor), then by start time
    const sorted = [...trackClips].sort((a, b) => {
      const aPri = priorityIds.has(a.id) ? 0 : 1;
      const bPri = priorityIds.has(b.id) ? 0 : 1;
      if (aPri !== bPri)
        return aPri - bPri;
      return a.start - b.start;
    });

    // Build occupied intervals from priority clips first, then fit others
    const placed: Array<{ id: string, start: number, end: number }> = [];

    for (const clip of sorted) {
      let start = clip.start;
      const duration = clip.duration;

      if (!priorityIds.has(clip.id) && duration > 0) {
        // duration <= 0 のクリップで while ループに入ると進捗が出ず無限ループになり得るためスキップ
        // Push right until no overlap with already-placed clips
        let hasOverlap = true;
        let safetyCounter = 0;
        const SAFETY_LIMIT = placed.length + 1;
        while (hasOverlap && safetyCounter <= SAFETY_LIMIT) {
          hasOverlap = false;
          for (const p of placed) {
            if (start < p.end && start + duration > p.start) {
              start = p.end;
              hasOverlap = true;
              break;
            }
          }
          safetyCounter += 1;
        }
      }

      placed.push({ id: clip.id, start, end: start + duration });

      if (start !== clip.start) {
        result.set(clip.id, { ...clip, start });
      }
    }
  }

  return Array.from(result.values());
}

const defaultTextOverlay: TextOverlayStyle = {
  text: "New Text",
  fontSize: 48,
  fontFamily: "Inter, sans-serif",
  fontWeight: "bold",
  color: "#ffffff",
  backgroundColor: "#000000",
  backgroundOpacity: 0,
  textAlign: "center",
  position: { x: 50, y: 50 },
  animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
};

export function useTimelineState({
  initialMedia,
  initialClips,
  initialStoryboard: _initialStoryboard, // FIXME: unused
  onPreviewStale,
}: UseTimelineStateOptions): UseTimelineStateResult {
  // Media state
  const [media, setMedia] = useState<MediaItem[]>(initialMedia || []);
  const [tracks, setTracks] = useState<Track[]>(INITIAL_TRACKS);
  const [timelineClips, setTimelineClips] = useState<TimelineClip[]>(initialClips || []);

  // History for undo/redo
  const [history, setHistory] = useState<TimelineClipsDiff[]>([]);
  const [future, setFuture] = useState<TimelineClipsDiff[]>([]);
  // ドラッグ操作中の pre-drag スナップショット (undo 用)
  const dragSnapshotRef = useRef<TimelineClip[] | null>(null);
  const clipboardRef = useRef<TimelineClip[]>([]);

  // UI state
  const [zoomLevel, setZoomLevel] = useState(40);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [tool, setTool] = useState<"select" | "razor">("select");

  useBlobUrlLifecycle(media, initialMedia || []);

  // Derived values
  const mediaMap = useMemo(() => {
    return media.reduce((acc, item) => ({ ...acc, [item.id]: item }), {} as Record<string, MediaItem>);
  }, [media]);

  const contentDuration = Math.max(0, ...timelineClips.map(c => c.start + c.duration));
  const timelineDuration = Math.max(10, contentDuration + 2);

  const selectionBounds = useMemo(() => {
    if (selectedClipIds.length === 0)
      return null;
    const selectedClips = timelineClips.filter(c => selectedClipIds.includes(c.id));
    if (selectedClips.length === 0)
      return null;
    const start = Math.min(...selectedClips.map(c => c.start));
    const end = Math.max(...selectedClips.map(c => c.start + c.duration));
    return { start, end };
  }, [selectedClipIds, timelineClips]);

  const markPreviewStale = useCallback(() => {
    onPreviewStale?.();
  }, [onPreviewStale]);

  const isTrackLocked = useCallback((trackId: string): boolean => {
    return tracks.some(track => track.id === trackId && track.isLocked);
  }, [tracks]);

  const isClipEditLocked = useCallback((clip: TimelineClip): boolean => {
    return clip.isLocked === true || isTrackLocked(clip.trackId);
  }, [isTrackLocked]);

  const commitTimelineChange = useCallback((updater: (prev: TimelineClip[]) => TimelineClip[]) => {
    setTimelineClips((prev) => {
      const next = updater(prev);
      const diff = buildTimelineClipsDiff(prev, next);
      if (!diff) {
        return prev;
      }
      setHistory((prevHistory) => {
        const nextHistory = [...prevHistory, diff];
        return nextHistory.length > MAX_HISTORY_SIZE ? nextHistory.slice(-MAX_HISTORY_SIZE) : nextHistory;
      });
      setFuture([]);
      return next;
    });
  }, []);

  // Backward-compatible API: this hook now records history from computed diffs during mutation.
  const pushToHistory = useCallback(() => {}, []);

  // ドラッグ開始時に呼ぶ: 現在のクリップ配列を snapshot して以後の変更を記録できるようにする
  const beginDragSnapshot = useCallback(() => {
    setTimelineClips((prev) => {
      dragSnapshotRef.current = prev;
      return prev;
    });
  }, []);

  // ドラッグ終了時に呼ぶ: snapshot と現在状態の diff を 1 件の undo として履歴に積む
  const commitDragSnapshot = useCallback(() => {
    const snapshot = dragSnapshotRef.current;
    dragSnapshotRef.current = null;
    if (!snapshot)
      return;
    setTimelineClips((current) => {
      const snapshotById = new Map(snapshot.map(clip => [clip.id, clip]));
      const priorityIds = new Set(
        current
          .filter((clip) => {
            const before = snapshotById.get(clip.id);
            return before && (
              before.start !== clip.start
              || before.trackId !== clip.trackId
              || before.duration !== clip.duration
            );
          })
          .map(clip => clip.id),
      );
      const resolved = resolveTrackOverlaps(current, priorityIds);
      const diff = buildTimelineClipsDiff(snapshot, resolved);
      if (diff) {
        setHistory((prevHistory) => {
          const nextHistory = [...prevHistory, diff];
          return nextHistory.length > MAX_HISTORY_SIZE ? nextHistory.slice(-MAX_HISTORY_SIZE) : nextHistory;
        });
        setFuture([]);
        return resolved;
      }
      return resolved;
    });
  }, []);

  // 連打時に古いクロージャから history/future を読まないよう、updater 経由で取り出す
  const undo = useCallback(() => {
    setHistory((prevHistory) => {
      const diff = prevHistory[prevHistory.length - 1];
      if (!diff)
        return prevHistory;
      setTimelineClips(prev => applyUndoTimelineClipsDiff(prev, diff));
      setFuture(prevFuture => [diff, ...prevFuture]);
      return prevHistory.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((prevFuture) => {
      const diff = prevFuture[0];
      if (!diff)
        return prevFuture;
      setTimelineClips(prev => applyRedoTimelineClipsDiff(prev, diff));
      setHistory(prevHistory => [...prevHistory, diff]);
      return prevFuture.slice(1);
    });
  }, []);

  // Clip/track handlers
  const handleClipUpdate = useCallback(
    (id: string, chg: Partial<TimelineClip>, opts?: TimelineClipUpdateOptions) => {
      setTimelineClips((prev) => {
        const current = prev.find(c => c.id === id);
        if (!current)
          return prev;
        // isLocked 単独の更新（ロック解除操作）はクリップ自身のロックの例外とする。
        // 例外にしないと、ロック済みクリップを UI から二度と解除できなくなる。
        // トラックロックは解除操作も含めて全操作をブロックする（トラック単位の凍結を優先）。
        const isLockToggleOnly = Object.keys(chg).length === 1 && Object.hasOwn(chg, "isLocked");
        const isBlocked = isLockToggleOnly
          ? isTrackLocked(current.trackId)
          : isClipEditLocked(current) || (!!chg.trackId && isTrackLocked(chg.trackId));
        if (isBlocked)
          return prev;
        const updated = prev.map(c => (c.id === id ? { ...c, ...chg } : c));
        if (opts?.resolveOverlaps === false)
          return updated;
        return resolveTrackOverlaps(updated, new Set([id]));
      });
      markPreviewStale();
    },
    [isClipEditLocked, isTrackLocked, markPreviewStale],
  );

  const handleTrackUpdate = useCallback((id: string, chg: Partial<Track>) => {
    setTracks(prev => prev.map(t => (t.id === id ? { ...t, ...chg } : t)));
  }, []);

  const handleReorderTracks = useCallback((trackIds: string[]) => {
    setTracks((prev) => {
      const trackMap = new Map(prev.map(t => [t.id, t]));
      return trackIds
        .map((id, index) => {
          const t = trackMap.get(id);
          return t ? { ...t, order: index } : undefined;
        })
        .filter((t): t is Track => !!t);
    });
  }, []);

  const handleSelectClips = useCallback((ids: string[]) => {
    setSelectedClipIds(ids);
  }, []);

  const handleZoomChange = useCallback((zoom: number) => {
    setZoomLevel(zoom);
  }, []);

  const handleAddToTimeline = useCallback(
    (item: MediaItem) => {
      const trackId = getDefaultTrackIdForMediaItem(item, tracks);
      if (isTrackLocked(trackId))
        return;
      const clipsOnTrack = timelineClips.filter(c => c.trackId === trackId);
      const start = clipsOnTrack.length > 0 ? Math.max(...clipsOnTrack.map(c => c.start + c.duration)) : 0;
      const newClip: TimelineClip = {
        speed: 1,
        id: `clip-${Date.now()}`,
        mediaId: item.id,
        trackId,
        start,
        duration: item.duration,
        offset: 0,
        volume: 1,
      };
      commitTimelineChange(prev => [...prev, newClip]);
      setSelectedClipIds([newClip.id]);
      markPreviewStale();
    },
    [commitTimelineChange, isTrackLocked, tracks, timelineClips, markPreviewStale],
  );

  const handleAddToTimelineAt = useCallback(
    (item: MediaItem, trackId: string, start: number) => {
      if (isTrackLocked(trackId))
        return;
      const newClip: TimelineClip = {
        speed: 1,
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        mediaId: item.id,
        trackId,
        start,
        duration: item.duration,
        offset: 0,
        volume: 1,
      };
      commitTimelineChange(prev => resolveTrackOverlaps([...prev, newClip], new Set([newClip.id])));
      setSelectedClipIds([newClip.id]);
      markPreviewStale();
    },
    [commitTimelineChange, isTrackLocked, markPreviewStale],
  );

  const isMediaUsedInTimeline = useCallback(
    (mediaId: string): boolean => timelineClips.some(c => c.mediaId === mediaId),
    [timelineClips],
  );

  const handleRemoveMedia = useCallback(
    (item: MediaItem) => {
      commitTimelineChange(prev => prev.filter(c => c.mediaId !== item.id));
      setMedia(prev => prev.filter(m => m.id !== item.id));
      if (selectedClipIds.length > 0) {
        const stillExists = timelineClips.some(c => selectedClipIds.includes(c.id));
        if (!stillExists)
          setSelectedClipIds([]);
      }
    },
    [timelineClips, selectedClipIds, commitTimelineChange],
  );

  const handleSplitClip = useCallback(
    (clipId: string, splitTime: number) => {
      const clip = timelineClips.find(c => c.id === clipId);
      if (!clip || isClipEditLocked(clip))
        return;
      const relativeSplit = splitTime - clip.start;
      const firstDuration = relativeSplit;
      const secondDuration = clip.duration - relativeSplit;
      if (firstDuration < 0.1 || secondDuration < 0.1)
        return;
      const clip1: TimelineClip = { ...clip, duration: firstDuration };
      const clip2: TimelineClip = {
        ...clip,
        id: `clip-${Date.now()}-split`,
        start: splitTime,
        duration: secondDuration,
        offset: clip.offset + relativeSplit,
        volume: 1,
      };
      commitTimelineChange(prev => prev.map(c => (c.id === clipId ? clip1 : c)).concat(clip2));
      markPreviewStale();
    },
    [commitTimelineChange, isClipEditLocked, timelineClips, markPreviewStale],
  );

  const handleDetachAudio = useCallback(
    (clipId: string) => {
      const clip = timelineClips.find(c => c.id === clipId);
      if (!clip || isClipEditLocked(clip))
        return;
      // クリップと衝突しない最初のトラックを探す（現在のトラックを除く）。
      // ロック中トラックへ新規クリップを作るとロック保護をバイパスするため、
      // デタッチ先の候補からも除外する。移動先が無ければ何もしない。
      const candidateTracks = tracks.filter(t => t.id !== clip.trackId && !isTrackLocked(t.id));
      const targetTrackId
        = candidateTracks
          .find((t) => {
            const collisions = timelineClips.filter(
              c => c.trackId === t.id && !(c.start >= clip.start + clip.duration || c.start + c.duration <= clip.start),
            );
            return collisions.length === 0;
          })
          ?.id ?? candidateTracks[0]?.id;
      if (!targetTrackId)
        return;
      const audioClip: TimelineClip = {
        speed: 1,
        id: `audio-${Date.now()}`,
        mediaId: clip.mediaId,
        trackId: targetTrackId,
        start: clip.start,
        duration: clip.duration,
        offset: clip.offset,
        volume: 1,
      };
      commitTimelineChange(prev => [
        ...prev.map(c => (c.id === clipId ? { ...c, isAudioDetached: true } : c)),
        audioClip,
      ]);
      markPreviewStale();
    },
    [commitTimelineChange, isClipEditLocked, isTrackLocked, timelineClips, tracks, markPreviewStale],
  );

  const handleDeleteClip = useCallback(
    (clipIds: string[]) => {
      const requestedIds = new Set(clipIds);
      const lockedIds = new Set(timelineClips.filter(c => requestedIds.has(c.id) && isClipEditLocked(c)).map(c => c.id));
      const deletableIds = clipIds.filter(id => !lockedIds.has(id));
      if (deletableIds.length === 0)
        return;
      commitTimelineChange(prev => prev.filter(c => !deletableIds.includes(c.id)));
      setSelectedClipIds([]);
      markPreviewStale();
    },
    [commitTimelineChange, isClipEditLocked, timelineClips, markPreviewStale],
  );

  const handleRippleDeleteClip = useCallback(
    (clipIds: string[]) => {
      if (clipIds.length === 0)
        return;
      const clipsToDelete = timelineClips.filter(c => clipIds.includes(c.id) && !isClipEditLocked(c));
      if (clipsToDelete.length === 0)
        return;
      const deletableIds = clipsToDelete.map(c => c.id);
      const tracksAffected = new Set(clipsToDelete.map(c => c.trackId));
      commitTimelineChange((prev) => {
        let current = prev.filter(c => !deletableIds.includes(c.id));
        tracksAffected.forEach((tid) => {
          const deletedOnTrack = clipsToDelete.filter(c => c.trackId === tid).sort((a, b) => b.start - a.start);
          deletedOnTrack.forEach((dc) => {
            current = current.map((c) => {
              if (c.trackId === tid && c.start > dc.start) {
                return { ...c, start: c.start - dc.duration };
              }
              return c;
            });
          });
        });
        return current;
      });
      setSelectedClipIds([]);
      markPreviewStale();
    },
    [commitTimelineChange, isClipEditLocked, timelineClips, markPreviewStale],
  );

  const handleDuplicateClip = useCallback(
    (clipIds: string[]) => {
      if (clipIds.length === 0)
        return;
      const newClips: TimelineClip[] = [];
      const clipsToDuplicate = timelineClips.filter(c => clipIds.includes(c.id) && !isClipEditLocked(c));
      if (clipsToDuplicate.length === 0)
        return;
      clipsToDuplicate.forEach((clip) => {
        const insertPoint = clip.start + clip.duration;
        newClips.push({
          ...clip,
          id: `clip-${Date.now()}-${Math.random()}`,
          start: insertPoint,
          transition: undefined,
          volume: clip.volume ?? 1,
        });
      });
      const newIds = new Set(newClips.map(c => c.id));
      commitTimelineChange(prev => resolveTrackOverlaps([...prev, ...newClips], newIds));
      markPreviewStale();
    },
    [commitTimelineChange, isClipEditLocked, timelineClips, markPreviewStale],
  );

  const pasteClips = useCallback(
    (clipboard: TimelineClip[], atTime: number) => {
      if (clipboard.length === 0)
        return;

      const minStart = Math.min(...clipboard.map(c => c.start));
      const trackIds = new Set(tracks.map(t => t.id));
      const unlockedTracks = tracks.filter(track => !track.isLocked);
      const fallbackTrackId = unlockedTracks[unlockedTracks.length - 1]?.id ?? "v1";
      const timestamp = Date.now();
      const newClips = clipboard
        .map((clip, index): TimelineClip => ({
          ...clip,
          id: `clip-${timestamp}-${index}-${Math.random().toString(36).slice(2, 6)}`,
          trackId: trackIds.has(clip.trackId) && !isTrackLocked(clip.trackId) ? clip.trackId : fallbackTrackId,
          start: atTime + (clip.start - minStart),
          transition: undefined,
          volume: clip.volume ?? 1,
        }))
        .filter(clip => !isTrackLocked(clip.trackId));
      if (newClips.length === 0)
        return;
      const newIds = new Set(newClips.map(c => c.id));

      commitTimelineChange(prev => resolveTrackOverlaps([...prev, ...newClips], newIds));
      setSelectedClipIds(newClips.map(c => c.id));
      markPreviewStale();
    },
    [commitTimelineChange, isTrackLocked, markPreviewStale, tracks],
  );

  const handleCopySelectedClips = useCallback(() => {
    if (selectedClipIds.length === 0)
      return false;

    const selectedIdSet = new Set(selectedClipIds);
    const selectedClips = timelineClips.filter(c => selectedIdSet.has(c.id) && !isClipEditLocked(c));
    if (selectedClips.length === 0)
      return false;

    clipboardRef.current = structuredClone(selectedClips);
    return true;
  }, [isClipEditLocked, selectedClipIds, timelineClips]);

  const handleCutSelectedClips = useCallback(() => {
    if (handleCopySelectedClips()) {
      handleDeleteClip(selectedClipIds);
    }
  }, [handleCopySelectedClips, handleDeleteClip, selectedClipIds]);

  const handlePasteClipboard = useCallback(
    (atTime: number) => {
      pasteClips(structuredClone(clipboardRef.current), atTime);
    },
    [pasteClips],
  );

  const handleOverwriteClips = useCallback(
    (movedClipIds: string[]) => {
      const movedClips = timelineClips.filter(c => movedClipIds.includes(c.id));
      if (movedClips.length === 0)
        return;

      let clipsModified = false;
      let updatedClips = [...timelineClips];
      const clipsToDelete: string[] = [];
      const clipsToAdd: TimelineClip[] = [];

      movedClips.forEach((movedClip) => {
        const movedStart = movedClip.start;
        const movedEnd = movedClip.start + movedClip.duration;

        // Find overlapping clips on the same track (excluding the moved clip itself)
        const overlappingClips = updatedClips.filter(
          c =>
            c.trackId === movedClip.trackId
            && c.id !== movedClip.id
            && !movedClipIds.includes(c.id)
            && !c.isLocked
            && c.start < movedEnd
            && c.start + c.duration > movedStart,
        );

        overlappingClips.forEach((overlapClip) => {
          const overlapStart = overlapClip.start;
          const overlapEnd = overlapClip.start + overlapClip.duration;

          // Case 1: Moved clip completely covers the overlap clip - delete it
          if (movedStart <= overlapStart && movedEnd >= overlapEnd) {
            clipsToDelete.push(overlapClip.id);
            clipsModified = true;
          }
          // Case 2: Moved clip is in the middle of overlap clip - split into two
          else if (movedStart > overlapStart && movedEnd < overlapEnd) {
            // First part: from original start to moved start
            const firstPartDuration = movedStart - overlapStart;
            // Second part: from moved end to original end
            const secondPartStart = movedEnd;
            const secondPartDuration = overlapEnd - movedEnd;
            const secondPartOffset = overlapClip.offset + (movedEnd - overlapStart);

            // Update original clip to be the first part
            updatedClips = updatedClips.map(c =>
              c.id === overlapClip.id ? { ...c, duration: firstPartDuration } : c,
            );

            // Create second part as new clip
            clipsToAdd.push({
              ...overlapClip,
              id: `clip-${Date.now()}-split-${Math.random()}`,
              start: secondPartStart,
              duration: secondPartDuration,
              offset: secondPartOffset,
            });
            clipsModified = true;
          }
          // Case 3: Moved clip overlaps the start of overlap clip - trim start
          else if (movedStart <= overlapStart && movedEnd > overlapStart && movedEnd < overlapEnd) {
            const trimAmount = movedEnd - overlapStart;
            updatedClips = updatedClips.map(c =>
              c.id === overlapClip.id
                ? {
                    ...c,
                    start: movedEnd,
                    duration: c.duration - trimAmount,
                    offset: c.offset + trimAmount,
                  }
                : c,
            );
            clipsModified = true;
          }
          // Case 4: Moved clip overlaps the end of overlap clip - trim end
          else if (movedStart > overlapStart && movedStart < overlapEnd && movedEnd >= overlapEnd) {
            const newDuration = movedStart - overlapStart;
            updatedClips = updatedClips.map(c => (c.id === overlapClip.id ? { ...c, duration: newDuration } : c));
            clipsModified = true;
          }
        });
      });

      if (clipsModified) {
        // Remove deleted clips and add new split clips
        updatedClips = updatedClips.filter(c => !clipsToDelete.includes(c.id));
        updatedClips = [...updatedClips, ...clipsToAdd];
        // ドラッグ中はここで個別に履歴に積まず、commitDragSnapshot が一括で記録する
        if (dragSnapshotRef.current) {
          setTimelineClips(() => updatedClips);
        }
        else {
          commitTimelineChange(() => updatedClips);
        }
        markPreviewStale();
      }
    },
    [timelineClips, commitTimelineChange, markPreviewStale],
  );

  const handleAddTextClip = useCallback(
    (trackId: string, start: number, initialOverlay?: Partial<TextOverlayStyle>) => {
      if (isTrackLocked(trackId))
        return;
      const textOverlay: TextOverlayStyle = {
        ...defaultTextOverlay,
        ...initialOverlay,
        position: { ...defaultTextOverlay.position, ...initialOverlay?.position },
      };
      const newClip: TimelineClip = {
        speed: 1,
        id: `text-${Date.now()}`,
        mediaId: "", // Text clips don't have media
        trackId,
        start,
        duration: 3, // Default 3 second duration
        offset: 0,
        volume: 1,
        textOverlay,
      };
      commitTimelineChange(prev => resolveTrackOverlaps([...prev, newClip], new Set([newClip.id])));
      setSelectedClipIds([newClip.id]);
      markPreviewStale();
    },
    [commitTimelineChange, isTrackLocked, markPreviewStale],
  );

  const onToolChange = useCallback((newTool: "select" | "razor") => {
    setTool(newTool);
  }, []);

  return {
    media,
    setMedia,
    mediaMap,
    tracks,
    setTracks,
    timelineClips,
    setTimelineClips,
    selectedClipIds,
    setSelectedClipIds,
    selectionBounds,
    tool,
    setTool,
    zoomLevel,
    setZoomLevel,
    contentDuration,
    timelineDuration,
    history,
    future,
    pushToHistory,
    undo,
    redo,
    commitTimelineChange,
    handleClipUpdate,
    handleTrackUpdate,
    handleReorderTracks,
    handleSelectClips,
    handleZoomChange,
    handleAddToTimeline,
    handleAddToTimelineAt,
    isMediaUsedInTimeline,
    handleRemoveMedia,
    handleSplitClip,
    handleDetachAudio,
    handleDeleteClip,
    handleRippleDeleteClip,
    handleDuplicateClip,
    handleCopySelectedClips,
    handleCutSelectedClips,
    handlePasteClipboard,
    handleOverwriteClips,
    handleAddTextClip,
    beginDragSnapshot,
    commitDragSnapshot,
    onToolChange,
  };
}
