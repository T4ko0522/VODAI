import type { MediaItem } from "../../../types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveFileKey, resolveMediaItemUrl, resolveMediaItemUrls } from "../utils/resolve-media-urls";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

afterEach(() => {
  vi.restoreAllMocks();
  mockFetch.mockReset();
});

function media(overrides: Partial<MediaItem> & { id: string, url: string, type: MediaItem["type"] }): MediaItem {
  return {
    prompt: "test",
    duration: 5,
    aspectRatio: "16:9",
    status: "ready",
    ...overrides,
  };
}

describe("resolveFileKey", () => {
  it("objectKey を優先的に返す", () => {
    expect(
      resolveFileKey({ objectKey: "artifacts/a/b.mp4", url: "https://example.com/x" }),
    ).toBe("artifacts/a/b.mp4");
  });

  it("url が object_key 風 (http でない & / を含む) なら file_key として扱う", () => {
    expect(resolveFileKey({ url: "artifacts/user1/media/x.mp4" })).toBe("artifacts/user1/media/x.mp4");
  });

  it("http/https/blob/data URL は file_key 扱いしない", () => {
    expect(resolveFileKey({ url: "https://example.com/a.mp4" })).toBeNull();
    expect(resolveFileKey({ url: "http://example.com/a.mp4" })).toBeNull();
    expect(resolveFileKey({ url: "blob:http://localhost/abc" })).toBeNull();
    expect(resolveFileKey({ url: "data:image/png;base64,AAAA" })).toBeNull();
  });

  it("空文字 / / を含まない文字列は null", () => {
    expect(resolveFileKey({ url: "" })).toBeNull();
    expect(resolveFileKey({ url: "simple" })).toBeNull();
  });
});

describe("resolveMediaItemUrl", () => {
  it("objectKey を持つ場合は signed-url API を呼び URL を差し替える", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        object_key: "artifacts/resolve/item.mp4",
        method: "GET",
        expires_in: 900,
        url: "https://minio.example.com/signed?sig=abc",
      }),
    });

    const resolved = await resolveMediaItemUrl(media({
      id: "m1",
      url: "blob:http://localhost/foo",
      type: "video",
      objectKey: "artifacts/resolve/item.mp4",
    }));

    expect(resolved.url).toBe("https://minio.example.com/signed?sig=abc");
    expect(mockFetch).toHaveBeenCalledWith("/api/v1/storage/signed-url", expect.any(Object));
  });

  it("objectKey が無く http URL のみ → そのまま通す", async () => {
    const item = media({
      id: "m2",
      url: "https://example.com/a.mp3",
      type: "audio",
    });
    const resolved = await resolveMediaItemUrl(item);
    expect(resolved).toEqual(item);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("resolveMediaItemUrls", () => {
  it("配列全体を解決する", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        object_key: "artifacts/list/target.mp4",
        method: "GET",
        expires_in: 900,
        url: "https://minio.example.com/signed-a",
      }),
    });

    const list = [
      media({ id: "m1", url: "artifacts/list/target.mp4", type: "video", objectKey: "artifacts/list/target.mp4" }),
      media({ id: "m2", url: "https://example.com/c.mp3", type: "audio" }),
    ];
    const resolved = await resolveMediaItemUrls(list);
    expect(resolved[0]!.url).toBe("https://minio.example.com/signed-a");
    expect(resolved[1]!.url).toBe("https://example.com/c.mp3");
  });
});
