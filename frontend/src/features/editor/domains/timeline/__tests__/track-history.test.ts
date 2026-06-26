/**
 * F-A-02: トラック単位 ロック / ソロ / ミュート — track-history テスト
 * SSoT: docs/plans/2026-05-25-m2-p0-implementation/2_plan.md §1 F-A-02 §0-H
 * AC: 0_acceptance.md AC-3
 *
 * track-history.ts は timeline-history.ts パターン踏襲:
 *   buildTracksDiff(prev, next) → TracksDiff | null
 *   applyUndoTracksDiff(current, diff) → Track[]
 *   applyRedoTracksDiff(current, diff) → Track[]
 */

import type { Track } from "../../../types";
import { describe, expect, it } from "vitest";
import {
  applyRedoTracksDiff,
  applyUndoTracksDiff,
  buildTracksDiff,
} from "../state/track-history";

function makeTrack(id: string, overrides: Partial<Track> = {}): Track {
  return {
    id,
    name: `Track ${id}`,
    order: 0,
    ...overrides,
  };
}

describe("buildTracksDiff", () => {
  it("同一状態では null を返す", () => {
    const prev = [makeTrack("v1"), makeTrack("v2")];
    const next = [makeTrack("v1"), makeTrack("v2")];
    expect(buildTracksDiff(prev, next)).toBeNull();
  });

  it("isSolo 変更を diff として検出する", () => {
    const prev = [makeTrack("v1", { isSolo: false }), makeTrack("v2")];
    const next = [makeTrack("v1", { isSolo: true }), makeTrack("v2")];
    const diff = buildTracksDiff(prev, next);
    expect(diff).not.toBeNull();
    expect(diff?.updated.map(u => u.id)).toContain("v1");
  });

  it("isMuted 変更を diff として検出する", () => {
    const prev = [makeTrack("v1", { isMuted: false })];
    const next = [makeTrack("v1", { isMuted: true })];
    const diff = buildTracksDiff(prev, next);
    expect(diff).not.toBeNull();
  });

  it("isLocked 変更を diff として検出する", () => {
    const prev = [makeTrack("v1", { isLocked: false })];
    const next = [makeTrack("v1", { isLocked: true })];
    const diff = buildTracksDiff(prev, next);
    expect(diff).not.toBeNull();
  });
});

describe("applyUndoTracksDiff / applyRedoTracksDiff", () => {
  it("undo で元の状態に戻る (isSolo toggle)", () => {
    const prev = [makeTrack("v1", { isSolo: false }), makeTrack("v2")];
    const next = [makeTrack("v1", { isSolo: true }), makeTrack("v2")];
    const diff = buildTracksDiff(prev, next);
    expect(diff).not.toBeNull();
    if (!diff)
      return;

    const undone = applyUndoTracksDiff(next, diff);
    expect(undone).toEqual(prev);
  });

  it("redo で変更後の状態に戻る (isSolo toggle)", () => {
    const prev = [makeTrack("v1", { isSolo: false }), makeTrack("v2")];
    const next = [makeTrack("v1", { isSolo: true }), makeTrack("v2")];
    const diff = buildTracksDiff(prev, next);
    expect(diff).not.toBeNull();
    if (!diff)
      return;

    const undone = applyUndoTracksDiff(next, diff);
    const redone = applyRedoTracksDiff(undone, diff);
    expect(redone).toEqual(next);
  });

  it("複数トラックの変更を undo/redo できる", () => {
    const prev = [
      makeTrack("v1", { isSolo: false }),
      makeTrack("v2", { isMuted: false }),
    ];
    const next = [
      makeTrack("v1", { isSolo: true }),
      makeTrack("v2", { isMuted: true }),
    ];
    const diff = buildTracksDiff(prev, next);
    expect(diff).not.toBeNull();
    if (!diff)
      return;

    const undone = applyUndoTracksDiff(next, diff);
    const redone = applyRedoTracksDiff(undone, diff);

    expect(undone).toEqual(prev);
    expect(redone).toEqual(next);
  });
});
