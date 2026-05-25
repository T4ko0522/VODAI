"use client";

import type * as React from "react";

import type { MediaItem, TextOverlayStyle, TimelineClip, Track } from "../../../types";
import type { TimelineClipsDiff } from "../state/timeline-history";
import type { TracksDiff } from "../state/track-history";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  applyRedoTimelineClipsDiff,
  applyUndoTimelineClipsDiff,
  buildTimelineClipsDiff,
} from "../state/timeline-history";
import {
  applyRedoTracksDiff,
  applyUndoTracksDiff,
  buildTracksDiff,
} from "../state/track-history";
import { useBlobUrlLifecycle } from "./use-blob-url-lifecycle";

const MAX_HISTORY_SIZE = 100;

const MAX_TRACKS = 50;

const INITIAL_TRACKS: Track[] = Array.from({ length: MAX_TRACKS }, (_, i) => ({
  id: `v${i + 1}`,
  name: `Track ${i + 1}`,
  volume: 1,
  order: i,
}));

export type UseTimelineStateOptions = {
  initialMedia?: MediaItem[]
  initialClips?: TimelineClip[]
  onPreviewStale?: () => void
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
  commitTrackChange: (updater: (prev: Track[]) => Track[]) => void

  // Handlers
  handleClipUpdate: (id: string, chg: Partial<TimelineClip>) => void
  handleTrackUpdate: (id: string, chg: Partial<Track>) => void
  handleBulkUpdateClips: (clipIds: string[], changes: Partial<TimelineClip>) => void
  handleAutoSplitFromShots: (clipId: string, cutPointsMs: number[]) => void
  handleAddTrack: () => string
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
  onPreviewStale,
}: UseTimelineStateOptions): UseTimelineStateResult {
  // Media state
  const [media, setMedia] = useState<MediaItem[]>(initialMedia || []);
  const [tracks, setTracks] = useState<Track[]>(INITIAL_TRACKS);
  const [timelineClips, setTimelineClips] = useState<TimelineClip[]>(initialClips || []);

  // History for undo/redo (clips)
  const [history, setHistory] = useState<TimelineClipsDiff[]>([]);
  const [future, setFuture] = useState<TimelineClipsDiff[]>([]);
  // ドラッグ操作中の pre-drag スナップショット (undo 用)
  const dragSnapshotRef = useRef<TimelineClip[] | null>(null);
  // History for undo/redo (tracks — §0-H)
  const [_trackHistory, setTrackHistory] = useState<TracksDiff[]>([]);
  const [_trackFuture, setTrackFuture] = useState<TracksDiff[]>([]);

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

  const commitTrackChange = useCallback((updater: (prev: Track[]) => Track[]) => {
    setTracks((prev) => {
      const next = updater(prev);
      const diff = buildTracksDiff(prev, next);
      if (!diff)
        return prev;
      setTrackHistory((prevHistory) => {
        const nextHistory = [...prevHistory, diff];
        return nextHistory.length > MAX_HISTORY_SIZE ? nextHistory.slice(-MAX_HISTORY_SIZE) : nextHistory;
      });
      setTrackFuture([]);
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
      const diff = buildTimelineClipsDiff(snapshot, current);
      if (diff) {
        setHistory((prevHistory) => {
          const nextHistory = [...prevHistory, diff];
          return nextHistory.length > MAX_HISTORY_SIZE ? nextHistory.slice(-MAX_HISTORY_SIZE) : nextHistory;
        });
        setFuture([]);
      }
      return current;
    });
  }, []);

  // 連打時に古いクロージャから history/future を読まないよう、updater 経由で取り出す
  const undo = useCallback(() => {
    setHistory((prevHistory) => {
      const diff = prevHistory[prevHistory.length - 1];
      if (!diff) {
        // clips に何もなければ tracks を試みる
        setTrackHistory((prevTrackHistory) => {
          const trackDiff = prevTrackHistory[prevTrackHistory.length - 1];
          if (!trackDiff)
            return prevTrackHistory;
          setTracks(prev => applyUndoTracksDiff(prev, trackDiff));
          setTrackFuture(prevFuture => [trackDiff, ...prevFuture]);
          return prevTrackHistory.slice(0, -1);
        });
        return prevHistory;
      }
      setTimelineClips(prev => applyUndoTimelineClipsDiff(prev, diff));
      setFuture(prevFuture => [diff, ...prevFuture]);
      return prevHistory.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((prevFuture) => {
      const diff = prevFuture[0];
      if (!diff) {
        // clips に何もなければ tracks を試みる
        setTrackFuture((prevTrackFuture) => {
          const trackDiff = prevTrackFuture[0];
          if (!trackDiff)
            return prevTrackFuture;
          setTracks(prev => applyRedoTracksDiff(prev, trackDiff));
          setTrackHistory(prevHistory => [...prevHistory, trackDiff]);
          return prevTrackFuture.slice(1);
        });
        return prevFuture;
      }
      setTimelineClips(prev => applyRedoTimelineClipsDiff(prev, diff));
      setHistory(prevHistory => [...prevHistory, diff]);
      return prevFuture.slice(1);
    });
  }, []);

  // Clip/track handlers
  const handleClipUpdate = useCallback(
    (id: string, chg: Partial<TimelineClip>) => {
      setTimelineClips((prev) => {
        const clip = prev.find(c => c.id === id);
        if (!clip)
          return prev;
        if (clip.isLocked || tracks.find(t => t.id === clip.trackId)?.isLocked)
          return prev;
        const updated = prev.map(c => (c.id === id ? { ...c, ...chg } : c));
        return resolveTrackOverlaps(updated, new Set([id]));
      });
      markPreviewStale();
    },
    [markPreviewStale, tracks],
  );

  const handleTrackUpdate = useCallback((id: string, chg: Partial<Track>) => {
    commitTrackChange(prev => prev.map(t => (t.id === id ? { ...t, ...chg } : t)));
  }, [commitTrackChange]);

  const handleAddTrack = useCallback((): string => {
    const newId = `t${Date.now()}`;
    setTracks((prev) => {
      const nextNum = prev.length + 1;
      const maxOrder = prev.reduce((max, t) => Math.max(max, t.order), -1);
      return [
        ...prev,
        {
          id: newId,
          name: `Track ${nextNum}`,
          volume: 1,
          order: maxOrder + 1,
        },
      ];
    });
    return newId;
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
      const trackId = tracks[0]?.id ?? "v1";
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
    [commitTimelineChange, tracks, timelineClips, markPreviewStale],
  );

  const handleAddToTimelineAt = useCallback(
    (item: MediaItem, trackId: string, start: number) => {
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
    [commitTimelineChange, markPreviewStale],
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
      if (!clip)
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
    [commitTimelineChange, timelineClips, markPreviewStale],
  );

  const handleBulkUpdateClips = useCallback(
    (clipIds: string[], changes: Partial<TimelineClip>) => {
      if (clipIds.length === 0)
        return;
      commitTimelineChange(prev =>
        prev.map((c) => {
          if (!clipIds.includes(c.id))
            return c;
          // textOverlay は text / position を既存値で維持し、スタイル系のみ上書き
          if (changes.textOverlay && c.textOverlay) {
            return {
              ...c,
              ...changes,
              textOverlay: {
                ...changes.textOverlay,
                text: c.textOverlay.text,
                position: c.textOverlay.position,
              },
            };
          }
          return { ...c, ...changes };
        }),
      );
    },
    [commitTimelineChange],
  );

  const handleAutoSplitFromShots = useCallback(
    (clipId: string, cutPointsMs: number[]) => {
      const clip = timelineClips.find(c => c.id === clipId);
      if (!clip || cutPointsMs.length === 0)
        return;

      const clipEndSec = clip.start + clip.duration;
      // cut_points_ms はメディアの絶対時刻 (ms)。clip.offset を引いてクリップ内相対秒に変換し、
      // 有効範囲内 (0 < t < duration) のものだけタイムライン秒に戻す。
      const validCuts = cutPointsMs
        .map(ms => ms / 1000 - clip.offset) // → クリップ内相対秒
        .filter(t => t > 0 && t < clip.duration) // 範囲外は skip
        .map(t => clip.start + t) // → タイムライン秒
        .sort((a, b) => a - b);

      if (validCuts.length === 0)
        return;

      commitTimelineChange((prev) => {
        const withoutOriginal = prev.filter(c => c.id !== clipId);
        const boundaries = [clip.start, ...validCuts, clipEndSec];
        const splitClips: TimelineClip[] = [];
        const now = Date.now();
        for (let idx = 0; idx < boundaries.length - 1; idx++) {
          const segStart = boundaries[idx]!;
          const segEnd = boundaries[idx + 1]!;
          const segDuration = segEnd - segStart;
          if (segDuration < 0.1)
            continue;
          const segOffset = clip.offset + (segStart - clip.start);
          splitClips.push({
            ...clip,
            id: idx === 0 ? clip.id : `clip-${now}-split-${idx}-${Math.random().toString(36).slice(2, 7)}`,
            start: segStart,
            duration: segDuration,
            offset: segOffset,
          });
        }
        return [...withoutOriginal, ...splitClips];
      });
      markPreviewStale();
    },
    [commitTimelineChange, timelineClips, markPreviewStale],
  );

  const handleDetachAudio = useCallback(
    (clipId: string) => {
      const clip = timelineClips.find(c => c.id === clipId);
      if (!clip)
        return;
      // クリップと衝突しない最初のトラックを探す（現在のトラックを除く）
      const targetTrackId
        = tracks
          .filter(t => t.id !== clip.trackId)
          .find((t) => {
            const collisions = timelineClips.filter(
              c => c.trackId === t.id && !(c.start >= clip.start + clip.duration || c.start + c.duration <= clip.start),
            );
            return collisions.length === 0;
          })
          ?.id ?? tracks[1]?.id ?? tracks[0]?.id ?? "v2";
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
    [commitTimelineChange, timelineClips, tracks, markPreviewStale],
  );

  const handleDeleteClip = useCallback(
    (clipIds: string[]) => {
      commitTimelineChange((prev) => {
        const deletable = clipIds.filter((id) => {
          const clip = prev.find(c => c.id === id);
          if (!clip)
            return false;
          if (clip.isLocked || tracks.find(t => t.id === clip.trackId)?.isLocked)
            return false;
          return true;
        });
        return prev.filter(c => !deletable.includes(c.id));
      });
      setSelectedClipIds([]);
      markPreviewStale();
    },
    [commitTimelineChange, markPreviewStale, tracks],
  );

  const handleRippleDeleteClip = useCallback(
    (clipIds: string[]) => {
      if (clipIds.length === 0)
        return;
      const clipsToDelete = timelineClips.filter(c => clipIds.includes(c.id));
      const tracksAffected = new Set(clipsToDelete.map(c => c.trackId));
      commitTimelineChange((prev) => {
        let current = prev.filter(c => !clipIds.includes(c.id));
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
    [commitTimelineChange, timelineClips, markPreviewStale],
  );

  const handleDuplicateClip = useCallback(
    (clipIds: string[]) => {
      if (clipIds.length === 0)
        return;
      const newClips: TimelineClip[] = [];
      const clipsToDuplicate = timelineClips.filter(c => clipIds.includes(c.id));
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
    [commitTimelineChange, timelineClips, markPreviewStale],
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
    [commitTimelineChange, markPreviewStale],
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
    commitTrackChange,
    handleClipUpdate,
    handleTrackUpdate,
    handleBulkUpdateClips,
    handleAutoSplitFromShots,
    handleAddTrack,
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
    handleOverwriteClips,
    handleAddTextClip,
    beginDragSnapshot,
    commitDragSnapshot,
    onToolChange,
  };
}
