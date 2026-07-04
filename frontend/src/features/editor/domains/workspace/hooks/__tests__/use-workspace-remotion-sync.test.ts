import type { Marker, MediaItem, TimelineClip, Track } from "../../../../types";
import type { WorkspaceFile } from "../../state/workspace-store";

import { describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";

import {
  clipFilePath,
  computeDataSignature,
  generateClipFile,
  generateTimelineDataFile,
} from "../../../preview/utils/timeline-data-codegen";
import { applyWorkspaceToTimeline } from "../use-workspace-remotion-sync";

// ── Fixtures ─────────────────────────────────────────────

function makeRef(value: string | null = null): { current: string | null } {
  return { current: value };
}

function makeWorkspaceFiles(entries: Array<[string, string]>): Map<string, WorkspaceFile> {
  return new Map(entries.map(([path, content]) => [
    path,
    { path, content, language: "typescript" },
  ]));
}

type ApplyParams = Parameters<typeof applyWorkspaceToTimeline>[0];

function makeApplyParams(overrides: Partial<ApplyParams>): ApplyParams {
  return {
    workspaceFiles: new Map(),
    fps: 30,
    setMedia: vi.fn(),
    setTimelineClips: vi.fn(),
    resetCurrentTime: vi.fn(),
    lastAppliedSignatureRef: makeRef(),
    ...overrides,
  };
}

// ── Tests ────────────────────────────────────────────────

describe("applyWorkspaceToTimeline", () => {
  it("空 clips + 非空 media の timeline-data では media のみ復元し clips は触らない", async () => {
    // makeMedia は objectKey 無し → resolveSignedUrlsForMedia は fetch せず
    // 同一参照 (ok=true) を返すため、setMedia は 1 回で signature も確定する。
    const media = makeMedia();
    const dataContent = generateTimelineDataFile([], [makeTrack()], [media], 30);
    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const ref = makeRef();

    await applyWorkspaceToTimeline(makeApplyParams({
      workspaceFiles: makeWorkspaceFiles([["src/timeline-data.ts", dataContent]]),
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef: ref,
    }));

    expect(setMedia).toHaveBeenCalledTimes(1);
    const applied = setMedia.mock.calls[0]?.[0] as MediaItem[];
    expect(applied).toHaveLength(1);
    expect(applied[0]?.id).toBe(media.id);
    // clips には触らない (途中適用でユーザー操作を巻き戻さない)
    expect(setTimelineClips).not.toHaveBeenCalled();
    expect(resetCurrentTime).not.toHaveBeenCalled();
    // signature は syncTimelineToCode の空同期 (base + 空 clip 部分) と同じ形
    expect(ref.current).toBe(computeDataSignature(applied, []));
  });

  it("同じ workspaceFiles で 2 回適用しても 2 回目は signature 短絡で setMedia されない", async () => {
    const media = makeMedia();
    const dataContent = generateTimelineDataFile([], [makeTrack()], [media], 30);
    const workspaceFiles = makeWorkspaceFiles([["src/timeline-data.ts", dataContent]]);
    const setMedia = vi.fn();
    const ref = makeRef();
    const params = makeApplyParams({
      workspaceFiles,
      setMedia,
      lastAppliedSignatureRef: ref,
    });

    await applyWorkspaceToTimeline(params);
    expect(setMedia).toHaveBeenCalledTimes(1);
    const signatureAfterFirst = ref.current;

    await applyWorkspaceToTimeline(params);

    expect(setMedia).toHaveBeenCalledTimes(1);
    expect(ref.current).toBe(signatureAfterFirst);
  });

  it("空 clips + 空 media の timeline-data では何も適用しない (初期テンプレ相当)", async () => {
    const dataContent = generateTimelineDataFile([], [], [], 30);
    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const ref = makeRef();

    await applyWorkspaceToTimeline(makeApplyParams({
      workspaceFiles: makeWorkspaceFiles([["src/timeline-data.ts", dataContent]]),
      setMedia,
      setTimelineClips,
      lastAppliedSignatureRef: ref,
    }));

    expect(setMedia).not.toHaveBeenCalled();
    expect(setTimelineClips).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
  });

  it("非空 clips の timeline-data は従来どおり media と clips を両方適用する (回帰確認)", async () => {
    const media = makeMedia();
    const clip = makeClip({ mediaId: media.id });
    const dataContent = generateTimelineDataFile([clip], [makeTrack()], [media], 30);
    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const ref = makeRef();

    await applyWorkspaceToTimeline(makeApplyParams({
      workspaceFiles: makeWorkspaceFiles([["src/timeline-data.ts", dataContent]]),
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef: ref,
    }));

    expect(setMedia).toHaveBeenCalledTimes(1);
    expect(setTimelineClips).toHaveBeenCalledTimes(1);
    const appliedClips = setTimelineClips.mock.calls[0]?.[0] as TimelineClip[];
    expect(appliedClips).toHaveLength(1);
    expect(appliedClips[0]?.id).toBe(clip.id);
    expect(resetCurrentTime).toHaveBeenCalledTimes(1);
  });

  it("timeline-data の tracks (isMuted/isLocked/order) を timeline へ復元する", async () => {
    const media = makeMedia();
    const clip = makeClip({ mediaId: media.id, trackId: "v1" });
    const savedTrack = makeTrack({ id: "v1", order: 3, isMuted: true, isLocked: true });
    const dataContent = generateTimelineDataFile([clip], [savedTrack], [media], 30);
    const setTracks = vi.fn();

    await applyWorkspaceToTimeline(makeApplyParams({
      workspaceFiles: makeWorkspaceFiles([["src/timeline-data.ts", dataContent]]),
      setTracks,
    }));

    expect(setTracks).toHaveBeenCalledTimes(1);
    const updater = setTracks.mock.calls[0]?.[0] as (prev: Track[]) => Track[];
    const prev: Track[] = [
      makeTrack({ id: "v1", order: 0 }),
      makeTrack({ id: "v2", order: 1, isMuted: true, isLocked: true }),
    ];
    const next = updater(prev);
    // 保存された track は isMuted/isLocked/order が復元される
    expect(next[0]).toMatchObject({ id: "v1", order: 3, isMuted: true, isLocked: true });
    // 保存データに無い track のフラグはリセットされる (フルロードの意味論)
    expect(next[1]?.isMuted).not.toBe(true);
    expect(next[1]?.isLocked).not.toBe(true);
  });

  it("round-trip: mute → 保存 → apply で track.isMuted が復元され clip.volume は 0 に固定されない", async () => {
    const media = makeMedia();
    const clip = makeClip({ mediaId: media.id, trackId: "v1", volume: 0.5 });
    const mutedTrack = makeTrack({ id: "v1", isMuted: true });
    // 保存側の生成: timeline-data.ts + per-clip ファイル (mute はベイクしない)
    const dataContent = generateTimelineDataFile([clip], [mutedTrack], [media], 30);
    const clipContent = generateClipFile(clip, media);
    const setTimelineClips = vi.fn();
    const setTracks = vi.fn();

    await applyWorkspaceToTimeline(makeApplyParams({
      workspaceFiles: makeWorkspaceFiles([
        ["src/timeline-data.ts", dataContent],
        [clipFilePath(clip.id), clipContent],
      ]),
      setTimelineClips,
      setTracks,
    }));

    // clip.volume は本来の値のまま → track の mute 解除で音量が元に戻る
    const appliedClips = setTimelineClips.mock.calls[0]?.[0] as TimelineClip[];
    expect(appliedClips[0]?.volume).toBe(0.5);

    // track.isMuted が復元される
    const updater = setTracks.mock.calls[0]?.[0] as (prev: Track[]) => Track[];
    const next = updater([makeTrack({ id: "v1", order: 0 })]);
    expect(next[0]?.isMuted).toBe(true);
  });

  it("timeline-data の markers を復元する", async () => {
    const media = makeMedia();
    const clip = makeClip({ mediaId: media.id });
    const markers: Marker[] = [
      { id: "marker-1", time: 1.25, label: "Intro", color: "green" },
    ];
    const dataContent = generateTimelineDataFile([clip], [makeTrack()], [media], 30, markers);
    const setMarkers = vi.fn();

    await applyWorkspaceToTimeline(makeApplyParams({
      workspaceFiles: makeWorkspaceFiles([["src/timeline-data.ts", dataContent]]),
      setMarkers,
    }));

    expect(setMarkers).toHaveBeenCalledWith(markers);
  });
});
