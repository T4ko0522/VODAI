// ---------------------------------------------------------------------------
// Diff-based undo/redo pure functions for timeline clips
// ---------------------------------------------------------------------------
import type { TimelineClip } from "../../../types";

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
