import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia } from "@/__test-utils__/editor-factories";
import { createInitialTracks, useTimelineState } from "../use-timeline-state";

vi.mock("../use-blob-url-lifecycle", () => ({
  useBlobUrlLifecycle: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function setup(opts: Parameters<typeof useTimelineState>[0] = {}) {
  return renderHook(() => useTimelineState(opts));
}

// ---------------------------------------------------------------------------
// 0. createInitialTracks (プロジェクト切替リセット用)
// ---------------------------------------------------------------------------
describe("createInitialTracks", () => {
  it("mute / lock されていない初期トラック 50 本を毎回新しく生成する", () => {
    const tracks = createInitialTracks();
    expect(tracks).toHaveLength(50);
    expect(tracks[0]).toMatchObject({ id: "v1", order: 0 });
    for (const track of tracks) {
      expect(track.isMuted).toBeUndefined();
      expect(track.isLocked).toBeUndefined();
    }
    // プロジェクト切替リセットで前プロジェクトの状態を共有しない
    expect(createInitialTracks()).not.toBe(tracks);
  });
});

// ---------------------------------------------------------------------------
// 1. Initial state
// ---------------------------------------------------------------------------
describe("useTimelineState", () => {
  describe("initial state", () => {
    it("初期状態: クリップ・メディア空、トラック50本、zoomLevel=40", () => {
      const { result } = setup();
      expect(result.current.timelineClips).toEqual([]);
      expect(result.current.media).toEqual([]);
      expect(result.current.tracks).toHaveLength(50);
      expect(result.current.tracks[0]!.id).toBe("v1");
      expect(result.current.tracks[49]!.id).toBe("v50");
      expect(result.current.zoomLevel).toBe(40);
      expect(result.current.selectedClipIds).toEqual([]);
      expect(result.current.tool).toBe("select");
    });

    it("initialMedia / initialClips を渡すと反映される", () => {
      const media = [makeMedia()];
      const clips = [makeClip({ trackId: "v1" })];
      const { result } = setup({ initialMedia: media, initialClips: clips });
      expect(result.current.media).toEqual(media);
      expect(result.current.timelineClips).toEqual(clips);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. handleAddToTimeline
  // ---------------------------------------------------------------------------
  describe("handleAddToTimeline", () => {
    it("トラック末尾にクリップを追加し、選択・履歴を更新する", () => {
      const media = makeMedia({ id: "m1", duration: 5 });
      const { result } = setup({ initialMedia: [media] });

      act(() => {
        result.current.handleAddToTimeline(media);
      });

      expect(result.current.timelineClips).toHaveLength(1);
      const clip = result.current.timelineClips[0]!;
      expect(clip.mediaId).toBe("m1");
      expect(clip.trackId).toBe("v2");
      expect(clip.start).toBe(0);
      expect(clip.duration).toBe(5);
      expect(result.current.selectedClipIds).toEqual([clip.id]);
      expect(result.current.history).toHaveLength(1);
    });

    it("既存クリップがあるトラックでは末尾に追加される", () => {
      const media = makeMedia({ id: "m1", duration: 3 });
      const existing = makeClip({ id: "c0", trackId: "v2", start: 0, duration: 4, mediaId: "m1" });
      const { result } = setup({ initialMedia: [media], initialClips: [existing] });

      act(() => {
        result.current.handleAddToTimeline(media);
      });

      expect(result.current.timelineClips).toHaveLength(2);
      const added = result.current.timelineClips.find(c => c.id !== "c0")!;
      expect(added.trackId).toBe("v2");
      expect(added.start).toBe(4);
    });

    it("動画・画像・音声は2行目に配置する", () => {
      for (const type of ["video", "image", "audio"] as const) {
        const media = makeMedia({ id: `m-${type}`, type });
        const { result } = setup({ initialMedia: [media] });

        act(() => {
          result.current.handleAddToTimeline(media);
        });

        expect(result.current.timelineClips[0]!.trackId).toBe("v2");
      }
    });

    it("デフォルト行がロックされている場合は最初の未ロック行にフォールバックする", () => {
      const media = makeMedia({ id: "m1", type: "video" });
      const { result } = setup({ initialMedia: [media] });

      act(() => {
        result.current.setTracks(prev => prev.map(track => (track.id === "v2" ? { ...track, isLocked: true } : track)));
      });

      act(() => {
        result.current.handleAddToTimeline(media);
      });

      expect(result.current.timelineClips[0]!.trackId).toBe("v1");
    });
  });

  // ---------------------------------------------------------------------------
  // 3-4. handleSplitClip
  // ---------------------------------------------------------------------------
  describe("handleSplitClip", () => {
    it("中間で分割: 2つのクリップが作成され offset が正しい", () => {
      const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 4, offset: 0 });
      const { result } = setup({ initialClips: [clip] });

      act(() => {
        result.current.handleSplitClip("c1", 2);
      });

      const clips = result.current.timelineClips;
      expect(clips).toHaveLength(2);

      const first = clips.find(c => c.id === "c1")!;
      expect(first.duration).toBe(2);
      expect(first.start).toBe(0);

      const second = clips.find(c => c.id !== "c1")!;
      expect(second.start).toBe(2);
      expect(second.duration).toBe(2);
      expect(second.offset).toBe(2);
    });

    it("端に近すぎる分割 (< 0.1s) は拒否される", () => {
      const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 4 });
      const { result } = setup({ initialClips: [clip] });

      act(() => {
        result.current.handleSplitClip("c1", 0.05); // first part = 0.05s < 0.1
      });
      expect(result.current.timelineClips).toHaveLength(1);

      act(() => {
        result.current.handleSplitClip("c1", 3.95); // second part = 0.05s < 0.1
      });
      expect(result.current.timelineClips).toHaveLength(1);
    });
  });

  // ---------------------------------------------------------------------------
  // 5. handleDeleteClip
  // ---------------------------------------------------------------------------
  describe("handleDeleteClip", () => {
    it("指定クリップを削除し、選択をクリアする", () => {
      const clips = [
        makeClip({ id: "c1", trackId: "v1", start: 0, duration: 2 }),
        makeClip({ id: "c2", trackId: "v1", start: 2, duration: 3 }),
      ];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.setSelectedClipIds(["c1"]);
      });

      act(() => {
        result.current.handleDeleteClip(["c1"]);
      });

      expect(result.current.timelineClips).toHaveLength(1);
      expect(result.current.timelineClips[0]!.id).toBe("c2");
      expect(result.current.selectedClipIds).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  // 6. handleRippleDeleteClip
  // ---------------------------------------------------------------------------
  describe("handleRippleDeleteClip", () => {
    it("削除後、後続クリップが左にシフトする", () => {
      const clips = [
        makeClip({ id: "c1", trackId: "v1", start: 0, duration: 2 }),
        makeClip({ id: "c2", trackId: "v1", start: 2, duration: 3 }),
        makeClip({ id: "c3", trackId: "v1", start: 5, duration: 1 }),
      ];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.handleRippleDeleteClip(["c2"]);
      });

      expect(result.current.timelineClips).toHaveLength(2);
      const c3 = result.current.timelineClips.find(c => c.id === "c3")!;
      // c3 は c2 の duration(3) 分だけ左にシフトする
      expect(c3.start).toBe(2);
      expect(result.current.selectedClipIds).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  // 7. handleDuplicateClip
  // ---------------------------------------------------------------------------
  describe("handleDuplicateClip", () => {
    it("元クリップの直後にコピーが作成される", () => {
      const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3 });
      const { result } = setup({ initialClips: [clip] });

      act(() => {
        result.current.handleDuplicateClip(["c1"]);
      });

      expect(result.current.timelineClips).toHaveLength(2);
      const dup = result.current.timelineClips.find(c => c.id !== "c1")!;
      expect(dup.start).toBe(3);
      expect(dup.duration).toBe(3);
      expect(dup.mediaId).toBe("media-1");
      expect(dup.trackId).toBe("v1");
    });
  });

  describe("clipboard handlers", () => {
    it("相対位置を維持して貼り付け、新IDで選択し、undo で復元する", () => {
      const existing = makeClip({ id: "existing", trackId: "v1", start: 20, duration: 2 });
      const clipsToCopy = [
        makeClip({ id: "c1", trackId: "v2", start: 4, duration: 2 }),
        makeClip({ id: "c2", trackId: "v3", start: 7, duration: 1 }),
      ];
      const { result } = setup({ initialClips: [existing, ...clipsToCopy] });

      act(() => {
        result.current.setSelectedClipIds(["c1", "c2"]);
      });

      let copied = false;
      act(() => {
        copied = result.current.handleCopySelectedClips();
      });
      expect(copied).toBe(true);

      act(() => {
        result.current.handlePasteClipboard(10);
      });

      expect(result.current.timelineClips).toHaveLength(5);
      const pasted = result.current.timelineClips
        .filter(c => !["existing", "c1", "c2"].includes(c.id))
        .sort((a, b) => a.start - b.start);
      expect(pasted).toHaveLength(2);
      expect(pasted[0]!.id).not.toBe("c1");
      expect(pasted[1]!.id).not.toBe("c2");
      expect(pasted[0]!.start).toBe(10);
      expect(pasted[1]!.start).toBe(13);
      expect(pasted[0]!.trackId).toBe("v2");
      expect(pasted[1]!.trackId).toBe("v3");
      expect(result.current.selectedClipIds).toEqual(pasted.map(c => c.id));
      expect(result.current.history).toHaveLength(1);

      act(() => {
        result.current.undo();
      });

      expect(result.current.timelineClips).toEqual([existing, ...clipsToCopy]);
    });

    it("存在しない trackId は最終トラックへフォールバックする", () => {
      const clip = makeClip({ id: "c1", trackId: "missing", start: 4, duration: 2 });
      const { result } = setup({ initialClips: [clip] });

      act(() => {
        result.current.setSelectedClipIds(["c1"]);
      });
      act(() => {
        result.current.handleCopySelectedClips();
      });
      act(() => {
        result.current.handlePasteClipboard(1);
      });

      const pasted = result.current.timelineClips.find(c => c.id !== "c1")!;
      expect(pasted.trackId).toBe("v50");
    });

    it("選択クリップを cut すると内部クリップボードへコピーしてから削除する", () => {
      const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 2 });
      const { result } = setup({ initialClips: [clip] });

      act(() => {
        result.current.setSelectedClipIds(["c1"]);
      });
      act(() => {
        result.current.handleCutSelectedClips();
      });

      expect(result.current.timelineClips).toEqual([]);

      act(() => {
        result.current.handlePasteClipboard(5);
      });

      expect(result.current.timelineClips).toHaveLength(1);
      expect(result.current.timelineClips[0]!.id).not.toBe("c1");
      expect(result.current.timelineClips[0]!.start).toBe(5);
    });

    it("選択がない copy は false を返し貼り付け内容を更新しない", () => {
      const { result } = setup({ initialClips: [makeClip({ id: "c1", trackId: "v1" })] });

      let copied = true;
      act(() => {
        copied = result.current.handleCopySelectedClips();
      });

      expect(copied).toBe(false);
    });

    it("同一トラックの再生ヘッド位置に既存クリップがある場合、貼り付けたクリップをアンカーに既存クリップを右へ押し出す", () => {
      const source = makeClip({ id: "source", trackId: "v1", start: 0, duration: 2 });
      const existing = makeClip({ id: "existing", trackId: "v1", start: 4, duration: 2 });
      const { result } = setup({ initialClips: [source, existing] });

      act(() => {
        result.current.setSelectedClipIds(["source"]);
      });
      act(() => {
        result.current.handleCopySelectedClips();
      });
      act(() => {
        result.current.handlePasteClipboard(4);
      });

      const pasted = result.current.timelineClips.find(c => !["source", "existing"].includes(c.id))!;
      const pushedExisting = result.current.timelineClips.find(c => c.id === "existing")!;
      expect(pasted.start).toBe(4);
      expect(pushedExisting.start).toBe(6);
    });
  });

  // ---------------------------------------------------------------------------
  // 7.5 handleDetachAudio
  // ---------------------------------------------------------------------------
  describe("handleDetachAudio", () => {
    it("ロック中トラックをデタッチ先の候補から除外する", () => {
      const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3 });
      const { result } = setup({ initialClips: [clip] });

      // 衝突なしで最初に見つかる v2 をロックしておく
      act(() => {
        result.current.setTracks(prev => prev.map(t => (t.id === "v2" ? { ...t, isLocked: true } : t)));
      });
      act(() => {
        result.current.handleDetachAudio("c1");
      });

      const audioClip = result.current.timelineClips.find(c => c.id !== "c1");
      expect(audioClip).toBeTruthy();
      expect(audioClip!.trackId).not.toBe("v2");
      expect(result.current.timelineClips.find(c => c.id === "c1")!.isAudioDetached).toBe(true);
    });

    it("デタッチ先が全てロックされている場合は何もしない", () => {
      const clip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3 });
      const { result } = setup({ initialClips: [clip] });

      act(() => {
        result.current.setTracks(prev => prev.map(t => (t.id === "v1" ? t : { ...t, isLocked: true })));
      });
      act(() => {
        result.current.handleDetachAudio("c1");
      });

      expect(result.current.timelineClips).toHaveLength(1);
      expect(result.current.timelineClips[0]!.isAudioDetached).toBeUndefined();
    });
  });

  // ---------------------------------------------------------------------------
  // 8. handleClipUpdate
  // ---------------------------------------------------------------------------
  describe("handleClipUpdate", () => {
    it("クリップのプロパティを更新し、オーバーラップを解消する", () => {
      const clips = [
        makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3 }),
        makeClip({ id: "c2", trackId: "v1", start: 3, duration: 3 }),
      ];
      const { result } = setup({ initialClips: clips });

      // c1 の duration を 5 に伸ばすと c2 と重なる
      act(() => {
        result.current.handleClipUpdate("c1", { duration: 5 });
      });

      const c1 = result.current.timelineClips.find(c => c.id === "c1")!;
      const c2 = result.current.timelineClips.find(c => c.id === "c2")!;
      expect(c1.duration).toBe(5);
      // c2 は c1 の終了位置 (5) 以降に押し出される
      expect(c2.start).toBeGreaterThanOrEqual(c1.start + c1.duration);
    });

    it("resolveOverlaps=false の場合は重なっても他クリップを押し出さない", () => {
      const clips = [
        makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3 }),
        makeClip({ id: "c2", trackId: "v1", start: 5, duration: 3 }),
      ];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.handleClipUpdate("c2", { start: 1 }, { resolveOverlaps: false });
      });

      const c1 = result.current.timelineClips.find(c => c.id === "c1")!;
      const c2 = result.current.timelineClips.find(c => c.id === "c2")!;
      expect(c1.start).toBe(0);
      expect(c2.start).toBe(1);
    });

    it("ロック済みクリップの通常プロパティ更新はブロックされる", () => {
      const clips = [makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3, isLocked: true })];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.handleClipUpdate("c1", { start: 5 });
      });

      expect(result.current.timelineClips[0]!.start).toBe(0);
    });

    it("ロック済みクリップでも isLocked 単独更新（ロック解除）は適用される", () => {
      const clips = [makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3, isLocked: true })];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.handleClipUpdate("c1", { isLocked: false });
      });

      expect(result.current.timelineClips[0]!.isLocked).toBe(false);

      // 解除後は通常の更新も通る
      act(() => {
        result.current.handleClipUpdate("c1", { start: 5 });
      });
      expect(result.current.timelineClips[0]!.start).toBe(5);
    });

    it("ロック中トラック上のクリップは isLocked 単独更新もブロックされる", () => {
      const clips = [makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3, isLocked: true })];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.setTracks(prev => prev.map(track => (track.id === "v1" ? { ...track, isLocked: true } : track)));
      });
      act(() => {
        result.current.handleClipUpdate("c1", { isLocked: false });
      });

      expect(result.current.timelineClips[0]!.isLocked).toBe(true);
    });

    it("ドラッグ確定時に一括でオーバーラップを解消し、undo で開始前へ戻る", () => {
      const clips = [
        makeClip({ id: "left", trackId: "v1", start: 0, duration: 3 }),
        makeClip({ id: "dragged", trackId: "v1", start: 5, duration: 3 }),
      ];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.beginDragSnapshot();
      });
      act(() => {
        result.current.handleClipUpdate("dragged", { start: 1 }, { resolveOverlaps: false });
      });

      expect(result.current.timelineClips.find(c => c.id === "left")!.start).toBe(0);
      expect(result.current.timelineClips.find(c => c.id === "dragged")!.start).toBe(1);
      expect(result.current.history).toHaveLength(0);

      act(() => {
        result.current.commitDragSnapshot();
      });

      const left = result.current.timelineClips.find(c => c.id === "left")!;
      const dragged = result.current.timelineClips.find(c => c.id === "dragged")!;
      expect(dragged.start).toBe(1);
      expect(left.start).toBe(dragged.start + dragged.duration);
      expect(result.current.history).toHaveLength(1);

      act(() => {
        result.current.undo();
      });

      expect(result.current.timelineClips).toEqual(clips);
    });

    it("ドラッグ確定時は duration 変更クリップも priority として固定する", () => {
      const clips = [
        makeClip({ id: "other", trackId: "v1", start: 0, duration: 5 }),
        makeClip({ id: "trimmed", trackId: "v1", start: 0, duration: 3 }),
      ];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.beginDragSnapshot();
      });
      act(() => {
        result.current.handleClipUpdate("trimmed", { duration: 6 }, { resolveOverlaps: false });
      });
      act(() => {
        result.current.commitDragSnapshot();
      });

      const trimmed = result.current.timelineClips.find(c => c.id === "trimmed")!;
      const other = result.current.timelineClips.find(c => c.id === "other")!;
      expect(trimmed.start).toBe(0);
      expect(trimmed.duration).toBe(6);
      expect(other.start).toBeGreaterThanOrEqual(trimmed.start + trimmed.duration);
    });

    it("ドラッグ確定時に diff がなくても resolved 状態を返し、履歴は積まない", () => {
      const clips = [
        makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3 }),
        makeClip({ id: "c2", trackId: "v1", start: 3, duration: 3 }),
      ];
      const { result } = setup({ initialClips: clips });
      const before = result.current.timelineClips;

      act(() => {
        result.current.beginDragSnapshot();
      });
      act(() => {
        result.current.commitDragSnapshot();
      });

      expect(result.current.timelineClips).not.toBe(before);
      expect(result.current.timelineClips).toEqual(clips);
      expect(result.current.history).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------
  // 9. undo / redo
  // ---------------------------------------------------------------------------
  describe("undo / redo", () => {
    it("commitTimelineChange で履歴記録、undo で復元、redo で再適用", () => {
      const { result } = setup();

      // クリップ追加
      const newClip = makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3 });
      act(() => {
        result.current.commitTimelineChange(() => [newClip]);
      });
      expect(result.current.timelineClips).toHaveLength(1);
      expect(result.current.history).toHaveLength(1);

      // undo
      act(() => {
        result.current.undo();
      });
      expect(result.current.timelineClips).toHaveLength(0);
      expect(result.current.history).toHaveLength(0);
      expect(result.current.future).toHaveLength(1);

      // redo
      act(() => {
        result.current.redo();
      });
      expect(result.current.timelineClips).toHaveLength(1);
      expect(result.current.timelineClips[0]!.id).toBe("c1");
      expect(result.current.history).toHaveLength(1);
      expect(result.current.future).toHaveLength(0);
    });

    it("新しい変更を行うと future がクリアされる", () => {
      const { result } = setup();

      act(() => {
        result.current.commitTimelineChange(() => [makeClip({ id: "c1" })]);
      });
      act(() => {
        result.current.undo();
      });
      expect(result.current.future).toHaveLength(1);

      // 新しい変更
      act(() => {
        result.current.commitTimelineChange(() => [makeClip({ id: "c2" })]);
      });
      expect(result.current.future).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------
  // 10. handleAddTextClip
  // ---------------------------------------------------------------------------
  describe("handleAddTextClip", () => {
    it("テキストクリップを作成し、デフォルトのオーバーレイを持つ", () => {
      const { result } = setup();

      act(() => {
        result.current.handleAddTextClip("v1", 2, { text: "Hello" });
      });

      expect(result.current.timelineClips).toHaveLength(1);
      const clip = result.current.timelineClips[0]!;
      expect(clip.trackId).toBe("v1");
      expect(clip.start).toBe(2);
      expect(clip.duration).toBe(3); // default 3s
      expect(clip.mediaId).toBe("");
      expect(clip.textOverlay).toBeDefined();
      expect(clip.textOverlay!.text).toBe("Hello");
      expect(clip.textOverlay!.fontSize).toBe(48); // default
      expect(result.current.selectedClipIds).toEqual([clip.id]);
    });

    it("オーバーラップする場合はクリップが押し出される", () => {
      const existing = makeClip({ id: "c1", trackId: "v1", start: 2, duration: 3 });
      const { result } = setup({ initialClips: [existing] });

      act(() => {
        result.current.handleAddTextClip("v1", 2);
      });

      const clips = result.current.timelineClips;
      expect(clips).toHaveLength(2);
      // テキストクリップが priority なので既存クリップが押し出される
      const textClip = clips.find(c => c.textOverlay !== undefined)!;
      const c1 = clips.find(c => c.id === "c1")!;
      expect(textClip.start).toBe(2);
      expect(c1.start).toBeGreaterThanOrEqual(textClip.start + textClip.duration);
    });
  });

  // ---------------------------------------------------------------------------
  // 11. handleReorderTracks
  // ---------------------------------------------------------------------------
  describe("handleReorderTracks", () => {
    it("トラックの order を並び替える", () => {
      const { result } = setup();

      act(() => {
        result.current.handleReorderTracks(["v3", "v1", "v2"]);
      });

      const tracks = result.current.tracks;
      const v3 = tracks.find(t => t.id === "v3")!;
      const v1 = tracks.find(t => t.id === "v1")!;
      const v2 = tracks.find(t => t.id === "v2")!;
      expect(v3.order).toBe(0);
      expect(v1.order).toBe(1);
      expect(v2.order).toBe(2);
      // 指定されなかったトラックは結果から除外される
      expect(tracks).toHaveLength(3);
    });
  });

  // ---------------------------------------------------------------------------
  // 12. handleRemoveMedia
  // ---------------------------------------------------------------------------
  describe("handleRemoveMedia", () => {
    it("メディアと紐づくクリップを削除する", () => {
      const media = makeMedia({ id: "m1" });
      const clips = [
        makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3, mediaId: "m1" }),
        makeClip({ id: "c2", trackId: "v1", start: 3, duration: 2, mediaId: "m2" }),
      ];
      const { result } = setup({ initialMedia: [media, makeMedia({ id: "m2" })], initialClips: clips });

      act(() => {
        result.current.handleRemoveMedia(media);
      });

      expect(result.current.media).toHaveLength(1);
      expect(result.current.media[0]!.id).toBe("m2");
      expect(result.current.timelineClips).toHaveLength(1);
      expect(result.current.timelineClips[0]!.id).toBe("c2");
    });
  });

  // ---------------------------------------------------------------------------
  // 13. resolveTrackOverlaps (間接テスト)
  // ---------------------------------------------------------------------------
  describe("resolveTrackOverlaps (indirect)", () => {
    it("priority クリップが固定され、非priority クリップが右に押し出される", () => {
      // c1(0-3) と c2(1-4) を配置、c2 を priority として handleClipUpdate
      const clips = [
        makeClip({ id: "c1", trackId: "v1", start: 0, duration: 3 }),
        makeClip({ id: "c2", trackId: "v1", start: 5, duration: 3 }),
      ];
      const { result } = setup({ initialClips: clips });

      // c2 を start=1 に移動 → c1 と重なる → c2 が priority なので c1 が右に押し出される
      act(() => {
        result.current.handleClipUpdate("c2", { start: 1 });
      });

      const c1 = result.current.timelineClips.find(c => c.id === "c1")!;
      const c2 = result.current.timelineClips.find(c => c.id === "c2")!;
      expect(c2.start).toBe(1); // priority なので固定
      expect(c1.start).toBeGreaterThanOrEqual(c2.start + c2.duration);
    });
  });

  // ---------------------------------------------------------------------------
  // 14. handleOverwriteClips
  // ---------------------------------------------------------------------------
  describe("handleOverwriteClips", () => {
    it("Case 1: 移動クリップが完全にカバー → 被覆クリップ削除", () => {
      const clips = [
        makeClip({ id: "moved", trackId: "v1", start: 0, duration: 10 }),
        makeClip({ id: "target", trackId: "v1", start: 2, duration: 3 }),
      ];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.handleOverwriteClips(["moved"]);
      });

      expect(result.current.timelineClips.find(c => c.id === "target")).toBeUndefined();
      expect(result.current.timelineClips.find(c => c.id === "moved")).toBeDefined();
    });

    it("Case 3: 移動クリップが開始部分を覆う → trim-start", () => {
      const clips = [
        makeClip({ id: "moved", trackId: "v1", start: 0, duration: 3 }),
        makeClip({ id: "target", trackId: "v1", start: 1, duration: 5, offset: 0 }),
      ];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.handleOverwriteClips(["moved"]);
      });

      const target = result.current.timelineClips.find(c => c.id === "target")!;
      expect(target).toBeDefined();
      // moved は 0-3、target は元々 1-6 → trim-start で target は 3-6 になる
      expect(target.start).toBe(3);
      expect(target.duration).toBe(3);
      expect(target.offset).toBe(2);
    });

    it("Case 4: 移動クリップが末尾部分を覆う → trim-end", () => {
      const clips = [
        makeClip({ id: "target", trackId: "v1", start: 0, duration: 5 }),
        makeClip({ id: "moved", trackId: "v1", start: 3, duration: 5 }),
      ];
      const { result } = setup({ initialClips: clips });

      act(() => {
        result.current.handleOverwriteClips(["moved"]);
      });

      const target = result.current.timelineClips.find(c => c.id === "target")!;
      expect(target).toBeDefined();
      // target は元々 0-5、moved は 3-8 → trim-end で target は 0-3 になる
      expect(target.start).toBe(0);
      expect(target.duration).toBe(3);
    });
  });
});
