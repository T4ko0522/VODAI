import type { Marker, TimelineClip } from "../../../../types";
import type { WorkspaceFile } from "../../state/workspace-store";

import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";

import { syncTimelineToCode, useTimelineToCodeSync } from "../use-timeline-to-code-sync";

// ── Mocks ────────────────────────────────────────────────

const mockCreateFile = vi.fn();
const mockUpdateFile = vi.fn();
const mockDeleteFile = vi.fn();
let mockFiles: Map<string, WorkspaceFile>;

vi.mock("../../state/workspace-store", () => ({
  useWorkspaceStore: {
    getState: () => ({
      files: mockFiles,
      createFile: mockCreateFile,
      updateFile: mockUpdateFile,
      deleteFile: mockDeleteFile,
    }),
  },
}));

const mockClipFilePath = vi.fn((id: string) => `src/clips/${id}.tsx`);
const mockComputeDataSignature = vi.fn(() => "sig-base");
const mockComputeTimelineWriteSignature = vi.fn(() => "sig-write");
const mockGenerateClipFile = vi.fn((
  clip: TimelineClip,
  _media?: ReturnType<typeof makeMedia>,
) => `// ${clip.id} code`);
const mockGenerateCompositionFile = vi.fn(() => "// composition");
const mockGenerateTimelineDataFile = vi.fn((
  _clips?: TimelineClip[],
  _tracks?: ReturnType<typeof makeTrack>[],
  _media?: ReturnType<typeof makeMedia>[],
  _fps?: number,
  _markers?: Marker[],
) => "// timeline-data");
const mockPatchClipPropsBlock = vi.fn<(existing: string, generated: string) => string | null>();
const mockMigrateLegacyClipFile = vi.fn<(existing: string, generated: string) => string | null>();

vi.mock("../../../preview/utils/timeline-data-codegen", () => ({
  clipFilePath: (id: string) => mockClipFilePath(id),
  computeDataSignature: () => mockComputeDataSignature(),
  computeTimelineWriteSignature: () => mockComputeTimelineWriteSignature(),
  // eslint-disable-next-line ts/no-explicit-any -- vi.mock factory の型制約回避
  generateClipFile: (clip: any, media: any) => mockGenerateClipFile(clip, media),
  generateCompositionFile: () => mockGenerateCompositionFile(),
  generateTimelineDataFile: (
    clips: TimelineClip[],
    tracks: ReturnType<typeof makeTrack>[],
    media: ReturnType<typeof makeMedia>[],
    fps: number,
    markers: Marker[],
  ) => mockGenerateTimelineDataFile(clips, tracks, media, fps, markers),
  migrateLegacyClipFile: (existing: string, generated: string) => mockMigrateLegacyClipFile(existing, generated),
  patchClipPropsBlock: (existing: string, generated: string) => mockPatchClipPropsBlock(existing, generated),
}));

// ── Fixtures ─────────────────────────────────────────────

function makeRef(value: string | null = null): { current: string | null } {
  return { current: value };
}

function makeSyncedRef(value = false): { current: boolean } {
  return { current: value };
}

// ── Helpers ──────────────────────────────────────────────

function resetMocks() {
  mockFiles = new Map();
  // 実装は signature 計算に "ストア実体" を読む。mock の create/update/delete に
  // 同じ side effect を付け、ファイル書き込みが mockFiles へ反映されるようにする。
  mockCreateFile.mockReset().mockImplementation((path: string, content: string) => {
    mockFiles.set(path, { path, content, language: "typescript" });
  });
  mockUpdateFile.mockReset().mockImplementation((path: string, content: string) => {
    mockFiles.set(path, { path, content, language: "typescript" });
  });
  mockDeleteFile.mockReset().mockImplementation((path: string) => {
    mockFiles.delete(path);
  });
  mockClipFilePath.mockReset().mockImplementation((id: string) => `src/clips/${id}.tsx`);
  mockComputeDataSignature.mockReset().mockReturnValue("sig-base");
  mockComputeTimelineWriteSignature.mockReset().mockReturnValue("sig-write");
  mockGenerateClipFile.mockReset().mockImplementation((clip: TimelineClip) => `// ${clip.id} code`);
  mockGenerateCompositionFile.mockReset().mockReturnValue("// composition");
  mockGenerateTimelineDataFile.mockReset().mockReturnValue("// timeline-data");
  // デフォルトはマーカ無し扱い (null) → 既存ファイルは preserve される
  mockPatchClipPropsBlock.mockReset().mockReturnValue(null);
  // デフォルトは旧テンプレート非該当 (null) → props パッチ経路へフォールバック
  mockMigrateLegacyClipFile.mockReset().mockReturnValue(null);
}

beforeEach(() => {
  resetMocks();
});

// ── Tests ────────────────────────────────────────────────

describe("useTimelineToCodeSync", () => {
  it("hydrationState が ready でない場合はファイル操作を行わない", () => {
    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "loading",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    expect(mockCreateFile).not.toHaveBeenCalled();
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("初回レンダーが clips=[] (非空を未観測) の場合はファイル操作を行わずフラグも false のまま", () => {
    const ref = makeRef();
    const syncedRef = makeSyncedRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: syncedRef,
      }),
    );

    expect(mockCreateFile).not.toHaveBeenCalled();
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(syncedRef.current).toBe(false);
  });

  it("非空 → 空の順でレンダーすると空内容で同期され clips/* が全削除される", () => {
    const ref = makeRef();
    const syncedRef = makeSyncedRef();
    const baseProps = {
      tracks: [makeTrack()],
      media: [makeMedia()],
      markers: [],
      fps: 30,
      lastAppliedSignatureRef: ref,
      hydrationState: "ready" as const,
      enabled: true,
      hasSyncedNonEmptyRef: syncedRef,
    };

    const { rerender } = renderHook(
      (p: typeof baseProps & { clips: TimelineClip[] }) => useTimelineToCodeSync(p),
      { initialProps: { ...baseProps, clips: [makeClip()] } },
    );

    // 非空を観測してフラグが true 化し、クリップファイルが作られている
    expect(syncedRef.current).toBe(true);
    expect(mockFiles.has("src/clips/clip-1.tsx")).toBe(true);

    mockCreateFile.mockClear();
    mockUpdateFile.mockClear();
    mockDeleteFile.mockClear();

    // ユーザーが最後の 1 クリップを削除した状態
    rerender({ ...baseProps, clips: [] });

    // timeline-data / Composition が空内容で更新され、clips/* が全削除される
    expect(mockUpdateFile).toHaveBeenCalledWith("src/timeline-data.ts", "// timeline-data");
    expect(mockUpdateFile).toHaveBeenCalledWith("src/Composition.tsx", "// composition");
    expect(mockDeleteFile).toHaveBeenCalledWith("src/clips/clip-1.tsx");
    expect(mockFiles.has("src/clips/clip-1.tsx")).toBe(false);
    // 署名は空状態 (base のみ、clip 部分は空文字) で安定する
    expect(ref.current).toBe("sig-base");
  });

  it("allowEmpty 未指定の syncTimelineToCode 直呼びは clips=[] で何もしない", () => {
    mockFiles.set("src/clips/clip-1.tsx", {
      path: "src/clips/clip-1.tsx",
      content: "// clip-1 code",
      language: "typescript",
    });
    const ref = makeRef();

    syncTimelineToCode({
      clips: [],
      tracks: [makeTrack()],
      media: [makeMedia()],
      markers: [],
      fps: 30,
      lastAppliedSignatureRef: ref,
    });

    expect(mockCreateFile).not.toHaveBeenCalled();
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(ref.current).toBeNull();
  });

  it("プロジェクト切替相当 (フラグ false リセット後) の clips=[] では同期しない", () => {
    const ref = makeRef();
    const syncedRef = makeSyncedRef();
    const baseProps = {
      tracks: [makeTrack()],
      media: [makeMedia()],
      markers: [],
      fps: 30,
      lastAppliedSignatureRef: ref,
      hydrationState: "ready" as const,
      enabled: true,
      hasSyncedNonEmptyRef: syncedRef,
    };

    const { rerender } = renderHook(
      (p: typeof baseProps & { clips: TimelineClip[] }) => useTimelineToCodeSync(p),
      { initialProps: { ...baseProps, clips: [makeClip()] } },
    );
    expect(syncedRef.current).toBe(true);

    // editor.tsx のプロジェクト切替リセットに相当
    syncedRef.current = false;
    ref.current = null;
    mockCreateFile.mockClear();
    mockUpdateFile.mockClear();
    mockDeleteFile.mockClear();

    rerender({ ...baseProps, clips: [] });

    expect(mockCreateFile).not.toHaveBeenCalled();
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
    expect(syncedRef.current).toBe(false);
  });

  it("署名が同一の場合はファイル操作を行わない（早期リターン）", () => {
    // 新仕様: clip 部分の signature は "ストア実体" から計算するため、
    // mockFiles に該当ファイルを置いておくことが前提条件になる。
    mockFiles.set("src/clips/clip-1.tsx", {
      path: "src/clips/clip-1.tsx",
      content: "// clip-1 code",
      language: "typescript",
    });
    mockFiles.set("src/timeline-data.ts", {
      path: "src/timeline-data.ts",
      content: "// timeline-data",
      language: "typescript",
    });
    mockFiles.set("src/Composition.tsx", {
      path: "src/Composition.tsx",
      content: "// composition",
      language: "typescriptreact",
    });
    // fullSignature = "sig-base" + "// clip-1 code" = "sig-base// clip-1 code"
    const ref = makeRef("sig-base// clip-1 code");
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    expect(mockCreateFile).not.toHaveBeenCalled();
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("新規クリップ追加時に timeline-data.ts, clip ファイル, Composition.tsx を作成する", () => {
    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    // timeline-data.ts の作成
    expect(mockCreateFile).toHaveBeenCalledWith("src/timeline-data.ts", "// timeline-data");
    // per-clip ファイルの作成
    expect(mockCreateFile).toHaveBeenCalledWith("src/clips/clip-1.tsx", "// clip-1 code");
    // Composition.tsx の作成
    expect(mockCreateFile).toHaveBeenCalledWith("src/Composition.tsx", "// composition");
  });

  it("markers を timeline-data 生成へ渡す", () => {
    const markers: Marker[] = [
      { id: "marker-1", time: 2, label: "Beat", color: "purple" },
    ];
    const ref = makeRef();

    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers,
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    expect(mockGenerateTimelineDataFile).toHaveBeenCalledWith(
      [makeClip()],
      [makeTrack()],
      [makeMedia()],
      30,
      markers,
    );
  });

  it("初回同期後に markers だけ変更された場合も timeline-data.ts を更新する", () => {
    const markers: Marker[] = [
      { id: "marker-1", time: 2, label: "Beat", color: "purple" },
    ];
    const clip = makeClip();
    const track = makeTrack();
    const media = makeMedia();
    mockFiles.set("src/clips/clip-1.tsx", {
      path: "src/clips/clip-1.tsx",
      content: "// clip-1 code",
      language: "typescript",
    });
    mockFiles.set("src/timeline-data.ts", {
      path: "src/timeline-data.ts",
      content: "// timeline-data without markers",
      language: "typescript",
    });
    mockFiles.set("src/Composition.tsx", {
      path: "src/Composition.tsx",
      content: "// composition",
      language: "typescriptreact",
    });
    mockGenerateTimelineDataFile.mockReturnValue("// timeline-data with markers");

    syncTimelineToCode({
      clips: [clip],
      tracks: [track],
      media: [media],
      markers,
      fps: 30,
      lastAppliedSignatureRef: makeRef("sig-base// clip-1 code"),
    });

    expect(mockUpdateFile).toHaveBeenCalledWith("src/timeline-data.ts", "// timeline-data with markers");
    expect(mockGenerateTimelineDataFile).toHaveBeenCalledWith([clip], [track], [media], 30, markers);
  });

  it("初回同期後に track の mute だけ変更された場合も timeline-data 更新へ進む", () => {
    const clip = makeClip();
    const track = makeTrack({ isMuted: true });
    const media = makeMedia();
    mockFiles.set("src/clips/clip-1.tsx", {
      path: "src/clips/clip-1.tsx",
      content: "// clip-1 code",
      language: "typescript",
    });
    mockFiles.set("src/timeline-data.ts", {
      path: "src/timeline-data.ts",
      content: "// timeline-data without muted track",
      language: "typescript",
    });
    mockFiles.set("src/Composition.tsx", {
      path: "src/Composition.tsx",
      content: "// composition",
      language: "typescriptreact",
    });

    syncTimelineToCode({
      clips: [clip],
      tracks: [track],
      media: [media],
      markers: [],
      fps: 30,
      lastAppliedSignatureRef: makeRef("sig-base// clip-1 code"),
    });

    // mute はクリップファイルへベイクせず timeline-data.ts (tracks) にのみ反映する
    expect(mockGenerateClipFile).toHaveBeenCalledWith(clip, media);
    expect(mockUpdateFile).toHaveBeenCalledWith("src/timeline-data.ts", "// timeline-data");
  });

  it("旧テンプレートのままの既存クリップは最新テンプレート全体で update する (migrate 経路)", () => {
    mockFiles.set("src/clips/clip-1.tsx", {
      path: "src/clips/clip-1.tsx",
      content: "// legacy template without volumeScale",
      language: "typescript",
    });
    mockMigrateLegacyClipFile.mockReturnValue("// clip-1 code");

    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    expect(mockMigrateLegacyClipFile).toHaveBeenCalledWith("// legacy template without volumeScale", "// clip-1 code");
    expect(mockUpdateFile).toHaveBeenCalledWith("src/clips/clip-1.tsx", "// clip-1 code");
    // migrate ヒット時は props パッチ経路を通らない
    expect(mockPatchClipPropsBlock).not.toHaveBeenCalled();
  });

  it("既存クリップに CLIP_PROPS マーカがある場合は patch 結果で update する", () => {
    // 既存のファイルをセットアップ（マーカ有り想定）
    mockFiles.set("src/clips/clip-1.tsx", {
      path: "src/clips/clip-1.tsx",
      content: "// old content with markers",
      language: "typescript",
    });
    // patchClipPropsBlock が patch 後の content を返す = マーカ有り扱い
    mockPatchClipPropsBlock.mockReturnValue("// patched content");

    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    // patchClipPropsBlock 経由の update が呼ばれる (生成 content そのものではなく patch 結果)
    expect(mockPatchClipPropsBlock).toHaveBeenCalledWith("// old content with markers", "// clip-1 code");
    expect(mockUpdateFile).toHaveBeenCalledWith("src/clips/clip-1.tsx", "// patched content");
    const clipCreateCalls = mockCreateFile.mock.calls.filter(
      ([path]) => path === "src/clips/clip-1.tsx",
    );
    expect(clipCreateCalls).toHaveLength(0);
  });

  it("既存クリップにマーカが無い (patch=null) 場合はファイルを保持する", () => {
    mockFiles.set("src/clips/clip-1.tsx", {
      path: "src/clips/clip-1.tsx",
      content: "// fully custom file (no markers)",
      language: "typescript",
    });
    // mockPatchClipPropsBlock は default で null を返す → patch 不能 → preserve

    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    // 既存ファイルへの update も create も走らない
    const clipUpdateCalls = mockUpdateFile.mock.calls.filter(
      ([path]) => path === "src/clips/clip-1.tsx",
    );
    expect(clipUpdateCalls).toHaveLength(0);
    const clipCreateCalls = mockCreateFile.mock.calls.filter(
      ([path]) => path === "src/clips/clip-1.tsx",
    );
    expect(clipCreateCalls).toHaveLength(0);
  });

  it("削除されたクリップの src/clips/* ファイルが除去される", () => {
    // 残すクリップ + 削除されたクリップのファイルがある状態
    mockFiles.set("src/clips/clip-stale.tsx", {
      path: "src/clips/clip-stale.tsx",
      content: "// stale",
      language: "typescript",
    });

    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    // stale なファイルが削除される
    expect(mockDeleteFile).toHaveBeenCalledWith("src/clips/clip-stale.tsx");
    // アクティブなクリップのファイルは削除されない
    const activeDeleteCalls = mockDeleteFile.mock.calls.filter(
      ([path]) => path === "src/clips/clip-1.tsx",
    );
    expect(activeDeleteCalls).toHaveLength(0);
  });

  it("同期後に署名が更新され、同じデータでの再レンダリングはno-opになる", () => {
    const ref = makeRef();
    const props = {
      clips: [makeClip()],
      tracks: [makeTrack()],
      media: [makeMedia()],
      markers: [],
      fps: 30,
      lastAppliedSignatureRef: ref,
      hydrationState: "ready" as const,
      enabled: true,
      hasSyncedNonEmptyRef: makeSyncedRef(),
    };

    const { rerender } = renderHook(
      (p: typeof props) => useTimelineToCodeSync(p),
      { initialProps: props },
    );

    // 初回同期後に署名が更新される
    expect(ref.current).toBe("sig-base// clip-1 code");

    // モック呼び出しをリセット
    mockCreateFile.mockReset();
    mockUpdateFile.mockReset();
    mockDeleteFile.mockReset();

    // 同じ props で再レンダリング（useEffect の deps は変化しないが念のため確認）
    rerender(props);

    expect(mockCreateFile).not.toHaveBeenCalled();
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("複数クリップの場合、全クリップファイルが作成され署名が正しく結合される", () => {
    const clip1 = makeClip({ id: "clip-1", mediaId: "media-1" });
    const clip2 = makeClip({ id: "clip-2", mediaId: "media-2" });
    const media1 = makeMedia({ id: "media-1" });
    const media2 = makeMedia({ id: "media-2", url: "https://example.com/v2.mp4" });

    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [clip1, clip2],
        tracks: [makeTrack()],
        media: [media1, media2],
        markers: [],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
        hasSyncedNonEmptyRef: makeSyncedRef(),
      }),
    );

    // 各クリップのファイルが作成される
    expect(mockCreateFile).toHaveBeenCalledWith("src/clips/clip-1.tsx", "// clip-1 code");
    expect(mockCreateFile).toHaveBeenCalledWith("src/clips/clip-2.tsx", "// clip-2 code");

    // 署名は baseSignature + 全クリップ内容を "|" で結合
    expect(ref.current).toBe("sig-base// clip-1 code|// clip-2 code");

    // generateClipFile が各クリップについて呼ばれている
    expect(mockGenerateClipFile).toHaveBeenCalledTimes(2);
  });
});
