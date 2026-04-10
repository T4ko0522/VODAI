import { afterEach, describe, expect, it, vi } from "vitest";
import { getStorageProxyUrl, uploadToArtifactStorage } from "../artifact-storage";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

describe("getStorageProxyUrl", () => {
  it("エンコードされた object key を含むプロキシ URL を返す", () => {
    const url = getStorageProxyUrl("artifacts/user1/proj1/public/media/file.png");
    expect(url).toBe("/api/v1/storage/media?key=artifacts%2Fuser1%2Fproj1%2Fpublic%2Fmedia%2Ffile.png");
  });
});

describe("uploadToArtifactStorage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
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

  it("成功時は objectKey とプロキシ URL を返す", async () => {
    const objectKey = "artifacts/user-1/proj-1/public/media/uuid-photo.png";
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ object_key: objectKey, put_url: "/api/v1/storage/put-signed", get_url: null }),
    });
    mockFetch.mockResolvedValueOnce({ ok: true });

    const file = new File(["data"], "photo.png", { type: "image/png" });
    const result = await uploadToArtifactStorage(file, "proj-1");

    expect(result).not.toBeNull();
    expect(result!.objectKey).toBe(objectKey);
    expect(result!.url).toBe(`/api/v1/storage/media?key=${encodeURIComponent(objectKey)}`);
  });
});
