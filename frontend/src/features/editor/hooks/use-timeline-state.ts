"use client";

import type * as React from "react";

import type { MediaItem, StoryboardPanel, TextOverlayStyle, TimelineClip, Track } from "../types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const MAX_HISTORY_SIZE = 100;

const INITIAL_TRACKS: Track[] = [
  { id: "v1", name: "Video 1", type: "video", volume: 1 },
  { id: "a1", name: "Audio 1", type: "audio", volume: 1 },
];

export type UseTimelineStateOptions = {
  initialMedia?: MediaItem[]
  initialClips?: TimelineClip[]
  initialStoryboard?: StoryboardPanel[]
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

  // Handlers
  handleClipUpdate: (id: string, chg: Partial<TimelineClip>) => void
  handleTrackUpdate: (id: string, chg: Partial<Track>) => void
  handleAddTrack: (type: "video" | "audio" | "text") => void
  handleReorderTracks: (trackIds: string[]) => void
  handleSelectClips: (ids: string[]) => void
  handleZoomChange: (zoom: number) => void
  handleAddToTimeline: (item: MediaItem) => void
  isMediaUsedInTimeline: (mediaId: string) => boolean
  handleRemoveMedia: (item: MediaItem) => void
  handleSplitClip: (clipId: string, splitTime: number) => void
  handleDetachAudio: (clipId: string) => void
  handleDeleteClip: (clipIds: string[]) => void
  handleRippleDeleteClip: (clipIds: string[]) => void
  handleDuplicateClip: (clipIds: string[]) => void
  handleAddTextClip: (trackId: string, start: number, initialOverlay?: Partial<TextOverlayStyle>) => void
  getOrCreateTextTrackId: () => string
  handleOverwriteClips: (movedClipIds: string[]) => void
  onToolChange: (newTool: "select" | "razor") => void
};

const defaultTextOverlay: TextOverlayStyle = {
  text: "New Text",
  fontSize: 48,
  fontFamily: "Inter, sans-serif",
  fontWeight: "bold",
  color: "#ffffff",
  backgroundColor: "#000000",
  backgroundOpacity: 50,
  textAlign: "center",
  position: { x: 50, y: 50 },
  animation: "fade-in",
};

export type TimelineClipsDiff = {
  added: TimelineClip[]
  removed: TimelineClip[]
  updated: Array<{
    id: string
    before: TimelineClip
    after: TimelineClip
  }>
  prevOrderIds: string[]
  nextOrderIds: string[]
};

function cloneClip(clip: TimelineClip): TimelineClip {
  if (typeof structuredClone === "function")
    return structuredClone(clip);
  return JSON.parse(JSON.stringify(clip)) as TimelineClip;
}

function isSameClip(a: TimelineClip, b: TimelineClip): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function buildTimelineClipsDiff(prev: TimelineClip[], next: TimelineClip[]): TimelineClipsDiff | null {
  const prevMap = new Map(prev.map(clip => [clip.id, clip]));
  const nextMap = new Map(next.map(clip => [clip.id, clip]));

  const added: TimelineClip[] = [];
  const removed: TimelineClip[] = [];
  const updated: TimelineClipsDiff["updated"] = [];

  for (const clip of next) {
    if (!prevMap.has(clip.id)) {
      added.push(cloneClip(clip));
    }
  }

  for (const clip of prev) {
    const nextClip = nextMap.get(clip.id);
    if (!nextClip) {
      removed.push(cloneClip(clip));
      continue;
    }
    if (!isSameClip(clip, nextClip)) {
      updated.push({
        id: clip.id,
        before: cloneClip(clip),
        after: cloneClip(nextClip),
      });
    }
  }

  const prevOrderIds = prev.map(clip => clip.id);
  const nextOrderIds = next.map(clip => clip.id);
  const orderChanged = prevOrderIds.join("\u0000") !== nextOrderIds.join("\u0000");

  if (added.length === 0 && removed.length === 0 && updated.length === 0 && !orderChanged) {
    return null;
  }

  return {
    added,
    removed,
    updated,
    prevOrderIds,
    nextOrderIds,
  };
}

export function applyUndoTimelineClipsDiff(current: TimelineClip[], diff: TimelineClipsDiff): TimelineClip[] {
  const byId = new Map(current.map(clip => [clip.id, cloneClip(clip)]));
  for (const clip of diff.added) {
    byId.delete(clip.id);
  }
  for (const changed of diff.updated) {
    byId.set(changed.id, cloneClip(changed.before));
  }
  for (const clip of diff.removed) {
    byId.set(clip.id, cloneClip(clip));
  }
  return diff.prevOrderIds.map(id => byId.get(id)).filter((clip): clip is TimelineClip => !!clip);
}

export function applyRedoTimelineClipsDiff(current: TimelineClip[], diff: TimelineClipsDiff): TimelineClip[] {
  const byId = new Map(current.map(clip => [clip.id, cloneClip(clip)]));
  for (const clip of diff.removed) {
    byId.delete(clip.id);
  }
  for (const changed of diff.updated) {
    byId.set(changed.id, cloneClip(changed.after));
  }
  for (const clip of diff.added) {
    byId.set(clip.id, cloneClip(clip));
  }
  return diff.nextOrderIds.map(id => byId.get(id)).filter((clip): clip is TimelineClip => !!clip);
}

export function countBlobObjectUrls(media: MediaItem[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of media) {
    if (!item.url.startsWith("blob:"))
      continue;
    counts.set(item.url, (counts.get(item.url) ?? 0) + 1);
  }
  return counts;
}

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

  // UI state
  const [zoomLevel, setZoomLevel] = useState(40);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [tool, setTool] = useState<"select" | "razor">("select");
  const blobUrlCountsRef = useRef<Map<string, number>>(countBlobObjectUrls(initialMedia || []));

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

  useEffect(() => {
    const prevCounts = blobUrlCountsRef.current;
    const nextCounts = countBlobObjectUrls(media);
    for (const [url, prevCount] of prevCounts) {
      const nextCount = nextCounts.get(url) ?? 0;
      if (prevCount > 0 && nextCount === 0) {
        URL.revokeObjectURL(url);
      }
    }
    blobUrlCountsRef.current = nextCounts;
  }, [media]);

  useEffect(() => {
    return () => {
      for (const url of blobUrlCountsRef.current.keys()) {
        URL.revokeObjectURL(url);
      }
      blobUrlCountsRef.current.clear();
    };
  }, []);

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

  const undo = useCallback(() => {
    if (history.length === 0)
      return;
    const diff = history[history.length - 1];
    setTimelineClips(prev => applyUndoTimelineClipsDiff(prev, diff));
    setHistory(prev => prev.slice(0, -1));
    setFuture(prev => [diff, ...prev]);
  }, [history]);

  const redo = useCallback(() => {
    if (future.length === 0)
      return;
    const diff = future[0];
    setTimelineClips(prev => applyRedoTimelineClipsDiff(prev, diff));
    setFuture(prev => prev.slice(1));
    setHistory(prev => [...prev, diff]);
  }, [future]);

  // Clip/track handlers
  const handleClipUpdate = useCallback(
    (id: string, chg: Partial<TimelineClip>) => {
      setTimelineClips(prev => prev.map(c => (c.id === id ? { ...c, ...chg } : c)));
      markPreviewStale();
    },
    [markPreviewStale],
  );

  const handleTrackUpdate = useCallback((id: string, chg: Partial<Track>) => {
    setTracks(prev => prev.map(t => (t.id === id ? { ...t, ...chg } : t)));
  }, []);

  const handleAddTrack = useCallback((type: "video" | "audio" | "text") => {
    setTracks((prev) => {
      const count = prev.filter(t => t.type === type).length + 1;
      const prefix = type === "video" ? "v" : type === "audio" ? "a" : "t";
      const newId = `${prefix}${Date.now()}`;
      const typeName = type === "video" ? "Video" : type === "audio" ? "Audio" : "Text";
      return [
        ...prev,
        {
          id: newId,
          name: `${typeName} ${count}`,
          type,
          volume: 1,
        },
      ];
    });
  }, []);

  const getOrCreateTextTrackId = useCallback(() => {
    const textTrack = tracks.find(t => t.type === "text");
    if (textTrack)
      return textTrack.id;
    const newId = `t${Date.now()}`;
    setTracks(prev => [
      ...prev,
      { id: newId, name: "Text 1", type: "text", volume: 1 },
    ]);
    return newId;
  }, [tracks]);

  const handleReorderTracks = useCallback((trackIds: string[]) => {
    setTracks((prev) => {
      const trackMap = new Map(prev.map(t => [t.id, t]));
      return trackIds.map(id => trackMap.get(id)!).filter(Boolean);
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
      const trackId = item.type === "audio" ? "a1" : "v1";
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
    [commitTimelineChange, timelineClips, markPreviewStale],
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

  const handleDetachAudio = useCallback(
    (clipId: string) => {
      const clip = timelineClips.find(c => c.id === clipId);
      if (!clip)
        return;
      const targetTrackId
        = ["a1", "a2"].find((tid) => {
          const collisions = timelineClips.filter(
            c => c.trackId === tid && !(c.start >= clip.start + clip.duration || c.start + c.duration <= clip.start),
          );
          return collisions.length === 0;
        }) || "a1";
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
    [commitTimelineChange, timelineClips, markPreviewStale],
  );

  const handleDeleteClip = useCallback(
    (clipIds: string[]) => {
      commitTimelineChange(prev => prev.filter(c => !clipIds.includes(c.id)));
      setSelectedClipIds([]);
      markPreviewStale();
    },
    [commitTimelineChange, markPreviewStale],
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
      commitTimelineChange((prev) => {
        let updated = [...prev];
        newClips.forEach((newClip) => {
          updated = updated.map((c) => {
            if (c.trackId === newClip.trackId && c.start >= newClip.start) {
              return { ...c, start: c.start + newClip.duration };
            }
            return c;
          });
          updated.push(newClip);
        });
        return updated;
      });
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
        setTimelineClips(updatedClips);
        markPreviewStale();
      }
    },
    [timelineClips, markPreviewStale],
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
      commitTimelineChange(prev => [...prev, newClip]);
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
    handleClipUpdate,
    handleTrackUpdate,
    handleAddTrack,
    handleReorderTracks,
    handleSelectClips,
    handleZoomChange,
    handleAddToTimeline,
    isMediaUsedInTimeline,
    handleRemoveMedia,
    handleSplitClip,
    handleDetachAudio,
    handleDeleteClip,
    handleRippleDeleteClip,
    handleDuplicateClip,
    handleOverwriteClips,
    handleAddTextClip,
    getOrCreateTextTrackId,
    onToolChange,
  };
}
