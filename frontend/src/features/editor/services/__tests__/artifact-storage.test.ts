import { afterEach, describe, expect, it, vi } from "vitest";
import { getMediaUrl, getStorageProxyUrl, uploadToArtifactStorage } from "../artifact-storage";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

describe("getStorageProxyUrl", () => {
  it("エンコードされた object key を含むプロキシ URL を返す", () => {
    const url = getStorageProxyUrl("artifacts/user1/proj1/public/media/file.png");
    expect(url).toBe("/api/v1/storage/media?key=artifacts%2Fuser1%2Fproj1%2Fpublic%2Fmedia%2Ffile.png");
  });
});

describe("getMediaUrl", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockFetch.mockReset();
  });

  it("signed-url エンドポイントに GET method で object_key を送り URL を返す", async () => {
    const signedUrl = "https://minio.example.com/artifacts/file?sig=abc";
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        object_key: "artifacts/user-1/proj-1/public/media/a.mp4",
        method: "GET",
        expires_in: 900,
        url: signedUrl,
      }),
    });

    const url = await getMediaUrl("artifacts/user-1/proj-1/public/media/a.mp4");

    expect(url).toBe(signedUrl);
    expect(mockFetch).toHaveBeenCalledWith("/api/v1/storage/signed-url", expect.objectContaining({
      method: "POST",
      credentials: "include",
    }));
    const call = mockFetch.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(call[1].body as string) as Record<string, unknown>;
    expect(body).toEqual({
      object_key: "artifacts/user-1/proj-1/public/media/a.mp4",
      method: "GET",
      expires_in: 900,
    });
    expect(body).not.toHaveProperty("content_type");
  });

  it("同一 objectKey は TTL の 80% 以内であれば再リクエストしない", async () => {
    const signedUrl = "https://minio.example.com/cached?sig=xyz";
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        object_key: "artifacts/cache/key.mp4",
        method: "GET",
        expires_in: 900,
        url: signedUrl,
      }),
    });

    const url1 = await getMediaUrl("artifacts/cache/key.mp4");
    const url2 = await getMediaUrl("artifacts/cache/key.mp4");

    expect(url1).toBe(signedUrl);
    expect(url2).toBe(signedUrl);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("サーバーエラー時は throw する", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500, statusText: "Internal Server Error" });
    await expect(getMediaUrl("artifacts/error/key.mp4")).rejects.toThrow("signed-url request failed");
  });
});

describe("uploadToArtifactStorage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockFetch.mockReset();
  });

  it("projectId が null の場合は null を返す", async () => {
    const file = new File(["test"], "test.png", { type: "image/png" });
    const result = await uploadToArtifactStorage(file, null);

    expect(result).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("sub_dir をリクエストに含める（デフォルト: media）", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 400, statusText: "Bad Request" });

    const file = new File(["test"], "test.png", { type: "image/png" });
    await expect(uploadToArtifactStorage(file, "proj-1")).rejects.toThrow("upload init failed");

    expect(mockFetch).toHaveBeenCalledWith("/api/v1/storage/upload", expect.objectContaining({
      body: JSON.stringify({
        project_id: "proj-1",
        sub_dir: "media",
        file_name: "test.png",
        content_type: "image/png",
      }),
    }));
  });

  it("sub_dir に audio を指定できる", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 400, statusText: "Bad Request" });

    const file = new File(["test"], "track.mp3", { type: "audio/mpeg" });
    await expect(uploadToArtifactStorage(file, "proj-1", "audio")).rejects.toThrow("upload init failed");

    expect(mockFetch).toHaveBeenCalledWith("/api/v1/storage/upload", expect.objectContaining({
      body: JSON.stringify({
        project_id: "proj-1",
        sub_dir: "audio",
        file_name: "track.mp3",
        content_type: "audio/mpeg",
      }),
    }));
  });

  it("sub_dir に fonts を指定できる", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 400, statusText: "Bad Request" });

    const file = new File(["test"], "font.woff2", { type: "font/woff2" });
    await expect(uploadToArtifactStorage(file, "proj-1", "fonts")).rejects.toThrow("upload init failed");

    expect(mockFetch).toHaveBeenCalledWith("/api/v1/storage/upload", expect.objectContaining({
      body: JSON.stringify({
        project_id: "proj-1",
        sub_dir: "fonts",
        file_name: "font.woff2",
        content_type: "font/woff2",
      }),
    }));
  });

  it("成功時は objectKey と signed-url 経由の URL を返す", async () => {
    const objectKey = "artifacts/user-1/proj-1/public/media/signed-upload.png";
    const signedGetUrl = "https://minio.example.com/signed-get?sig=123";

    // 1. upload init
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ object_key: objectKey, put_url: "/api/v1/storage/put-signed", get_url: null }),
    });
    // 2. PUT to MinIO
    mockFetch.mockResolvedValueOnce({ ok: true });
    // 3. signed-url (GET)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({
        object_key: objectKey,
        method: "GET",
        expires_in: 900,
        url: signedGetUrl,
      }),
    });

    const file = new File(["data"], "photo.png", { type: "image/png" });
    const result = await uploadToArtifactStorage(file, "proj-1");

    expect(result).not.toBeNull();
    expect(result!.objectKey).toBe(objectKey);
    expect(result!.url).toBe(signedGetUrl);
    // 3rd call は signed-url エンドポイント
    const call = mockFetch.mock.calls[2] as [string, RequestInit];
    expect(call[0]).toBe("/api/v1/storage/signed-url");
  });
});
