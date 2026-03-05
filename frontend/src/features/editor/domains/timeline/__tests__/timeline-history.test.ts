import type { TimelineClip } from "../../../types";
import { describe, expect, it } from "vitest";
import {
  applyRedoTimelineClipsDiff,
  applyUndoTimelineClipsDiff,
  buildTimelineClipsDiff,
} from "../state/timeline-history";

function makeClip(id: string, start: number, duration = 2): TimelineClip {
  return {
    id,
    mediaId: `media-${id}`,
    trackId: "v1",
    start,
    duration,
    offset: 0,
    speed: 1,
    volume: 1,
  };
}

describe("timeline diff history", () => {
  it("同一状態では差分を作らない", () => {
    const prev = [makeClip("a", 0)];
    const next = [makeClip("a", 0)];
    expect(buildTimelineClipsDiff(prev, next)).toBeNull();
  });

  it("追加・削除・更新を含む差分を構築できる", () => {
    const prev = [makeClip("a", 0), makeClip("b", 2)];
    const next = [makeClip("a", 1), makeClip("c", 3)];
    const diff = buildTimelineClipsDiff(prev, next);
    expect(diff).not.toBeNull();
    expect(diff?.updated.map(v => v.id)).toEqual(["a"]);
    expect(diff?.removed.map(v => v.id)).toEqual(["b"]);
    expect(diff?.added.map(v => v.id)).toEqual(["c"]);
  });

  it("undo/redo で元状態と変更後状態を復元できる", () => {
    const prev = [makeClip("a", 0), makeClip("b", 2)];
    const next = [makeClip("b", 4), makeClip("c", 6)];
    const diff = buildTimelineClipsDiff(prev, next);
    expect(diff).not.toBeNull();
    if (!diff)
      return;

    const undone = applyUndoTimelineClipsDiff(next, diff);
    const redone = applyRedoTimelineClipsDiff(undone, diff);

    expect(undone).toEqual(prev);
    expect(redone).toEqual(next);
  });
});
