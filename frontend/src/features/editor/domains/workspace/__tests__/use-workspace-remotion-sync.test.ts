// @vitest-environment jsdom
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { WorkspaceFile } from "../state/workspace-store";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeClip, makeMedia, makeTrack } from "@/__test-utils__/editor-factories";
import { computeDataSignature, generateTimelineDataFile } from "../../preview/utils/timeline-data-codegen";
import { applyWorkspaceToTimeline, useWorkspaceRemotionSync } from "../hooks/use-workspace-remotion-sync";

const DATA_PATH = "src/timeline-data.ts";
const FPS = 30;

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

afterEach(() => {
  vi.restoreAllMocks();
  mockFetch.mockReset();
});

function makeRef(value: string | null = null): { current: string | null } {
  return { current: value };
}

function buildWorkspaceFiles(media: MediaItem[], clips: TimelineClip[], tracks: Track[]): Map<string, WorkspaceFile> {
  const content = generateTimelineDataFile(clips, tracks, media, FPS);
  const files = new Map<string, WorkspaceFile>();
  files.set(DATA_PATH, { path: DATA_PATH, content, language: "typescript" });
  return files;
}

function mockSignedUrlsResponse(items: { object_key: string, url: string | null }[]): void {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: () => Promise.resolve({ items }),
  });
}

describe("applyWorkspaceToTimeline", () => {
  it("objectKey を持つ media がある場合、署名 URL 解決を待ってから 1 回だけ setMedia し、全 url が http(s) になる", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/a.mp4", status: "ready" }),
    ];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    mockSignedUrlsResponse([
      { object_key: "artifacts/u1/media/a.mp4", url: "https://minio.example.com/signed/a.mp4" },
    ]);

    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });

    // setMedia は 1 回だけ呼ばれる（raw objectKey での中間呼び出しが無い）
    expect(setMedia).toHaveBeenCalledTimes(1);
    const resolvedMedia = setMedia.mock.calls[0]![0] as MediaItem[];
    expect(resolvedMedia).toHaveLength(1);
    for (const m of resolvedMedia) {
      expect(m.url).toMatch(/^https?:\/\//);
    }
    expect(resolvedMedia[0]!.status).not.toBe("error");

    expect(setTimelineClips).toHaveBeenCalledTimes(1);
    expect(resetCurrentTime).toHaveBeenCalledTimes(1);
  });

  it("署名 URL 一括 API がエラーレスポンスを返した場合、raw objectKey を url に残さず status を error にする", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/broken.mp4", status: "ready" }),
    ];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      json: () => Promise.resolve({}),
    });

    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });

    expect(setMedia).toHaveBeenCalledTimes(1);
    const resolvedMedia = setMedia.mock.calls[0]![0] as MediaItem[];
    expect(resolvedMedia[0]!.status).toBe("error");
    // raw objectKey がそのまま url に残っていないこと
    expect(resolvedMedia[0]!.url).not.toBe("artifacts/u1/media/broken.mp4");
  });

  it("署名 URL リクエストが例外を投げた場合も status: error になる", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/x.mp4", status: "ready" }),
    ];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    mockFetch.mockRejectedValueOnce(new Error("network down"));

    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });

    const resolvedMedia = setMedia.mock.calls[0]![0] as MediaItem[];
    expect(resolvedMedia[0]!.status).toBe("error");
  });

  it("個別の object_key だけ解決できなかった場合、その media だけ error になる", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/ok.mp4", status: "ready" }),
      makeMedia({ id: "m2", type: "audio", objectKey: "artifacts/u1/audio/missing.wav", status: "ready" }),
    ];
    const clips = [
      makeClip({ id: "clip-1", mediaId: "m1" }),
      makeClip({ id: "clip-2", mediaId: "m2", trackId: "track-2" }),
    ];
    const tracks = [makeTrack(), makeTrack({ id: "track-2", name: "Track 2", order: 1 })];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    mockSignedUrlsResponse([
      { object_key: "artifacts/u1/media/ok.mp4", url: "https://minio.example.com/signed/ok.mp4" },
      { object_key: "artifacts/u1/audio/missing.wav", url: null },
    ]);

    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });

    const resolvedMedia = setMedia.mock.calls[0]![0] as MediaItem[];
    const okItem = resolvedMedia.find(m => m.id === "m1")!;
    const missingItem = resolvedMedia.find(m => m.id === "m2")!;
    expect(okItem.url).toBe("https://minio.example.com/signed/ok.mp4");
    expect(okItem.status).not.toBe("error");
    expect(missingItem.status).toBe("error");
  });

  it("objectKey を持つ media が無い場合は signed-urls API を呼ばず同期的に 1 回 setMedia する", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", url: "https://example.com/already-resolved.mp4", status: "ready" }),
    ];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });

    expect(mockFetch).not.toHaveBeenCalled();
    expect(setMedia).toHaveBeenCalledTimes(1);
    const resolvedMedia = setMedia.mock.calls[0]![0] as MediaItem[];
    expect(resolvedMedia[0]!.url).toBe("https://example.com/already-resolved.mp4");
  });

  it("同一 signature の場合は再適用しない（署名 URL API も呼ばれない）", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/a.mp4", status: "ready" }),
    ];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    mockSignedUrlsResponse([
      { object_key: "artifacts/u1/media/a.mp4", url: "https://minio.example.com/signed/a.mp4" },
    ]);

    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });
    expect(setMedia).toHaveBeenCalledTimes(1);

    // 2 回目: signature が変わっていないので早期リターンする
    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });

    expect(setMedia).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("解決後の media は objectKey を保持する（computeDataSignature 安定性の回帰ガード）", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/keep.mp4", status: "ready" }),
    ];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    mockSignedUrlsResponse([
      { object_key: "artifacts/u1/media/keep.mp4", url: "https://minio.example.com/signed/keep.mp4" },
    ]);

    const setMedia = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips: vi.fn(),
      resetCurrentTime: vi.fn(),
      lastAppliedSignatureRef,
    });

    const resolvedMedia = setMedia.mock.calls[0]![0] as MediaItem[];
    expect(resolvedMedia[0]!.objectKey).toBe("artifacts/u1/media/keep.mp4");
    // objectKey が保たれるため、URL 差し替え前後で computeDataSignature が不変であること
    // （署名 URL 差し替えで useTimelineToCodeSync が誤発火しないことの保証）
    expect(computeDataSignature(resolvedMedia, clips)).toBe(computeDataSignature(media, clips));
  });

  it("解決失敗時は signature を確定せず、次の適用でバッチ再試行が走る", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/retry.mp4", status: "ready" }),
    ];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    // 1 回目は失敗、2 回目は成功
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      json: () => Promise.resolve({}),
    });
    mockSignedUrlsResponse([
      { object_key: "artifacts/u1/media/retry.mp4", url: "https://minio.example.com/signed/retry.mp4" },
    ]);

    const setMedia = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips: vi.fn(),
      resetCurrentTime: vi.fn(),
      lastAppliedSignatureRef,
    });
    // 失敗時は signature を確定しない
    expect(lastAppliedSignatureRef.current).toBeNull();

    // 同じ workspaceFiles でも早期リターンせず再試行される
    await applyWorkspaceToTimeline({
      workspaceFiles,
      fps: FPS,
      setMedia,
      setTimelineClips: vi.fn(),
      resetCurrentTime: vi.fn(),
      lastAppliedSignatureRef,
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(setMedia).toHaveBeenCalledTimes(2);
    const retriedMedia = setMedia.mock.calls[1]![0] as MediaItem[];
    expect(retriedMedia[0]!.url).toBe("https://minio.example.com/signed/retry.mp4");
    expect(retriedMedia[0]!.status).not.toBe("error");
    // 成功したので signature が確定する
    expect(lastAppliedSignatureRef.current).not.toBeNull();
  });

  it("並行呼び出し: 古い解決が後から返っても最新 state を上書きしない", async () => {
    // call1: 遅く解決する（古い apply）
    let resolveSlow!: (value: unknown) => void;
    mockFetch.mockReturnValueOnce(new Promise((resolve) => {
      resolveSlow = resolve;
    }));
    // call2: 即座に解決する（新しい apply）
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        items: [{ object_key: "artifacts/u1/media/new.mp4", url: "https://minio.example.com/signed/new.mp4" }],
      }),
    });

    const mediaOld = [makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/old.mp4", status: "ready" })];
    const mediaNew = [makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/new.mp4", status: "ready" })];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];

    const setMedia = vi.fn();
    const refOld = makeRef();
    const refNew = makeRef();

    // 古い apply を開始（await 中で停止）
    const p1 = applyWorkspaceToTimeline({
      workspaceFiles: buildWorkspaceFiles(mediaOld, clips, tracks),
      fps: FPS,
      setMedia,
      setTimelineClips: vi.fn(),
      resetCurrentTime: vi.fn(),
      lastAppliedSignatureRef: refOld,
    });

    // 新しい apply を開始して先に完了させる
    await applyWorkspaceToTimeline({
      workspaceFiles: buildWorkspaceFiles(mediaNew, clips, tracks),
      fps: FPS,
      setMedia,
      setTimelineClips: vi.fn(),
      resetCurrentTime: vi.fn(),
      lastAppliedSignatureRef: refNew,
    });

    // この時点では新しい apply の setMedia のみ
    expect(setMedia).toHaveBeenCalledTimes(1);
    expect((setMedia.mock.calls[0]![0] as MediaItem[])[0]!.url).toBe("https://minio.example.com/signed/new.mp4");

    // 古い apply の解決を後から返す → 世代が古いので setMedia は増えない
    resolveSlow({
      ok: true,
      json: () => Promise.resolve({
        items: [{ object_key: "artifacts/u1/media/old.mp4", url: "https://minio.example.com/signed/old.mp4" }],
      }),
    });
    await p1;

    expect(setMedia).toHaveBeenCalledTimes(1);
    expect((setMedia.mock.calls[0]![0] as MediaItem[])[0]!.url).toBe("https://minio.example.com/signed/new.mp4");
  });
});

describe("useWorkspaceRemotionSync", () => {
  it("hydration 時に workspaceFiles から media/clips を解決して反映する", async () => {
    const media = [
      makeMedia({ id: "m1", type: "video", objectKey: "artifacts/u1/media/hook.mp4", status: "ready" }),
    ];
    const clips = [makeClip({ id: "clip-1", mediaId: "m1" })];
    const tracks = [makeTrack()];
    const workspaceFiles = buildWorkspaceFiles(media, clips, tracks);

    mockSignedUrlsResponse([
      { object_key: "artifacts/u1/media/hook.mp4", url: "https://minio.example.com/signed/hook.mp4" },
    ]);

    const setMedia = vi.fn();
    const setTimelineClips = vi.fn();
    const resetCurrentTime = vi.fn();
    const lastAppliedSignatureRef = makeRef();

    renderHook(() =>
      useWorkspaceRemotionSync({
        activeFilePath: null,
        workspaceFiles,
        fps: FPS,
        setMedia,
        setTimelineClips,
        resetCurrentTime,
        lastAppliedSignatureRef,
      }),
    );

    await waitFor(() => {
      expect(setMedia).toHaveBeenCalledTimes(1);
    });
    const resolvedMedia = setMedia.mock.calls[0]![0] as MediaItem[];
    expect(resolvedMedia[0]!.url).toBe("https://minio.example.com/signed/hook.mp4");
    expect(setTimelineClips).toHaveBeenCalledTimes(1);
  });
});
