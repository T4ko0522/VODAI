// @vitest-environment jsdom
import type { MediaItem } from "../../../types";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MediaThumbnail } from "../media-thumbnail";

const mockGetMediaUrl = vi.fn();
vi.mock("../../../services/artifact-storage", () => ({
  getMediaUrl: (objectKey: string) => mockGetMediaUrl(objectKey),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  mockGetMediaUrl.mockReset();
});

function media(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: "m1",
    url: "https://example.com/a.mp4",
    prompt: "test",
    duration: 5,
    aspectRatio: "16:9",
    status: "ready",
    type: "video",
    ...overrides,
  };
}

describe("mediaThumbnail", () => {
  it("status ready の video を item.url で描画する", () => {
    const item = media();
    const { container } = render(<MediaThumbnail item={item} width={80} height={45} lazy={false} />);
    const video = container.querySelector("video");
    expect(video?.getAttribute("src")).toBe(item.url);
  });

  it("video の読み込みエラー時、objectKey があれば 1 回だけ再取得して src を差し替える", async () => {
    const item = media({ objectKey: "artifacts/u1/media/a.mp4" });
    mockGetMediaUrl.mockResolvedValueOnce("https://minio.example.com/retried.mp4");
    const { container } = render(<MediaThumbnail item={item} width={80} height={45} lazy={false} />);
    const video = container.querySelector("video")!;
    fireEvent.error(video);

    await waitFor(() => {
      expect(container.querySelector("video")?.getAttribute("src")).toBe("https://minio.example.com/retried.mp4");
    });
    expect(mockGetMediaUrl).toHaveBeenCalledTimes(1);
    expect(mockGetMediaUrl).toHaveBeenCalledWith("artifacts/u1/media/a.mp4");
    expect(screen.queryByText("読み込み失敗")).toBeNull();
  });

  it("再取得後も失敗した場合はスピナーではなく明示的なエラー表示になる", async () => {
    const item = media({ objectKey: "artifacts/u1/media/a.mp4" });
    mockGetMediaUrl.mockRejectedValueOnce(new Error("still broken"));
    const { container } = render(<MediaThumbnail item={item} width={80} height={45} lazy={false} />);
    const video = container.querySelector("video")!;
    fireEvent.error(video);

    await waitFor(() => {
      expect(screen.getByText("読み込み失敗")).toBeTruthy();
    });
    expect(container.querySelector("video")).toBeNull();
  });

  it("objectKey が無い場合は自動リトライせず即座にエラー表示になる", async () => {
    const item = media();
    const { container } = render(<MediaThumbnail item={item} width={80} height={45} lazy={false} />);
    const video = container.querySelector("video")!;
    fireEvent.error(video);

    await waitFor(() => {
      expect(screen.getByText("読み込み失敗")).toBeTruthy();
    });
    expect(mockGetMediaUrl).not.toHaveBeenCalled();
  });

  it("2 回目のエラーはリトライせず即エラー表示にする（リトライ回数ガード）", async () => {
    const item = media({ objectKey: "artifacts/u1/media/a.mp4" });
    mockGetMediaUrl.mockResolvedValueOnce("https://minio.example.com/retried.mp4");
    const { container } = render(<MediaThumbnail item={item} width={80} height={45} lazy={false} />);
    fireEvent.error(container.querySelector("video")!);
    await waitFor(() => {
      expect(container.querySelector("video")?.getAttribute("src")).toBe("https://minio.example.com/retried.mp4");
    });

    fireEvent.error(container.querySelector("video")!);
    await waitFor(() => {
      expect(screen.getByText("読み込み失敗")).toBeTruthy();
    });
    // 2 回目は getMediaUrl を再度呼ばない
    expect(mockGetMediaUrl).toHaveBeenCalledTimes(1);
  });

  it("item.status === \"error\" の場合はロード試行せずエラー表示になる", () => {
    const item = media({ status: "error" });
    render(<MediaThumbnail item={item} width={80} height={45} lazy={false} />);
    expect(screen.getByText("読み込み失敗")).toBeTruthy();
    expect(mockGetMediaUrl).not.toHaveBeenCalled();
  });

  it("item.url が変わるとエラー状態がリセットされる（パネル側の再試行成功後を想定）", async () => {
    const item = media({ objectKey: "artifacts/u1/media/a.mp4" });
    mockGetMediaUrl.mockRejectedValueOnce(new Error("still broken"));
    const { container, rerender } = render(<MediaThumbnail item={item} width={80} height={45} lazy={false} />);
    fireEvent.error(container.querySelector("video")!);
    await waitFor(() => {
      expect(screen.getByText("読み込み失敗")).toBeTruthy();
    });

    const updatedItem: MediaItem = { ...item, url: "https://minio.example.com/fresh.mp4", status: "ready" };
    rerender(<MediaThumbnail item={updatedItem} width={80} height={45} lazy={false} />);

    expect(screen.queryByText("読み込み失敗")).toBeNull();
    expect(container.querySelector("video")?.getAttribute("src")).toBe("https://minio.example.com/fresh.mp4");
  });

  it("image タイプでも読み込みエラー時に objectKey から再取得する", async () => {
    const item = media({ type: "image", objectKey: "artifacts/u1/media/img.png" });
    mockGetMediaUrl.mockResolvedValueOnce("https://minio.example.com/img-retried.png");
    const { container } = render(<MediaThumbnail item={item} width={80} height={45} lazy={false} />);
    const img = container.querySelector("img")!;
    fireEvent.error(img);

    await waitFor(() => {
      expect(container.querySelector("img")?.getAttribute("src")).toBe("https://minio.example.com/img-retried.png");
    });
  });
});
