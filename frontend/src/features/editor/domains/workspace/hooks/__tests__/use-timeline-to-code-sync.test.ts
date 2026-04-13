import type { TimelineClip } from "../../../../types";
import type { WorkspaceFile } from "../../state/workspace-store";

import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";

import { useTimelineToCodeSync } from "../use-timeline-to-code-sync";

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
const mockGenerateClipFile = vi.fn((clip: TimelineClip) => `// ${clip.id} code`);
const mockGenerateCompositionFile = vi.fn(() => "// composition");
const mockGenerateTimelineDataFile = vi.fn(() => "// timeline-data");

vi.mock("../../../preview/utils/timeline-data-codegen", () => ({
  clipFilePath: (id: string) => mockClipFilePath(id),
  computeDataSignature: () => mockComputeDataSignature(),
  // eslint-disable-next-line ts/no-explicit-any -- vi.mock factory の型制約回避
  generateClipFile: (clip: any) => mockGenerateClipFile(clip),
  generateCompositionFile: () => mockGenerateCompositionFile(),
  generateTimelineDataFile: () => mockGenerateTimelineDataFile(),
}));

// ── Fixtures ─────────────────────────────────────────────

function makeRef(value: string | null = null): { current: string | null } {
  return { current: value };
}

// ── Helpers ──────────────────────────────────────────────

function resetMocks() {
  mockFiles = new Map();
  mockCreateFile.mockReset();
  mockUpdateFile.mockReset();
  mockDeleteFile.mockReset();
  mockClipFilePath.mockReset().mockImplementation((id: string) => `src/clips/${id}.tsx`);
  mockComputeDataSignature.mockReset().mockReturnValue("sig-base");
  mockGenerateClipFile.mockReset().mockImplementation((clip: TimelineClip) => `// ${clip.id} code`);
  mockGenerateCompositionFile.mockReset().mockReturnValue("// composition");
  mockGenerateTimelineDataFile.mockReset().mockReturnValue("// timeline-data");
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
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "loading",
        enabled: true,
      }),
    );

    expect(mockCreateFile).not.toHaveBeenCalled();
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("clips が空の場合はファイル操作を行わない", () => {
    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [],
        tracks: [makeTrack()],
        media: [makeMedia()],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
      }),
    );

    expect(mockCreateFile).not.toHaveBeenCalled();
    expect(mockUpdateFile).not.toHaveBeenCalled();
    expect(mockDeleteFile).not.toHaveBeenCalled();
  });

  it("署名が同一の場合はファイル操作を行わない（早期リターン）", () => {
    // fullSignature = "sig-base" + "// clip-1 code" = "sig-base// clip-1 code"
    const ref = makeRef("sig-base// clip-1 code");
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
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
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
      }),
    );

    // timeline-data.ts の作成
    expect(mockCreateFile).toHaveBeenCalledWith("src/timeline-data.ts", "// timeline-data");
    // per-clip ファイルの作成
    expect(mockCreateFile).toHaveBeenCalledWith("src/clips/clip-1.tsx", "// clip-1 code");
    // Composition.tsx の作成
    expect(mockCreateFile).toHaveBeenCalledWith("src/Composition.tsx", "// composition");
  });

  it("クリップ内容が変更された場合は既存ファイルを更新する（create ではなく update）", () => {
    // 既存のファイルをセットアップ（内容が異なる）
    mockFiles.set("src/clips/clip-1.tsx", {
      path: "src/clips/clip-1.tsx",
      content: "// old content",
      language: "typescript",
    });

    const ref = makeRef();
    renderHook(() =>
      useTimelineToCodeSync({
        clips: [makeClip()],
        tracks: [makeTrack()],
        media: [makeMedia()],
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
      }),
    );

    // clip ファイルは update が呼ばれる（content が異なるため）
    expect(mockUpdateFile).toHaveBeenCalledWith("src/clips/clip-1.tsx", "// clip-1 code");
    // create は呼ばれない（既存ファイルに対して）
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
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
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
      fps: 30,
      lastAppliedSignatureRef: ref,
      hydrationState: "ready" as const,
      enabled: true,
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
        fps: 30,
        lastAppliedSignatureRef: ref,
        hydrationState: "ready",
        enabled: true,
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
