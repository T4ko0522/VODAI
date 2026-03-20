import { describe, expect, it, vi } from "vitest";
import { getMediaRestoreIdentity, restoreWorkspaceAssets } from "../utils/restored-media";

describe("restoreWorkspaceAssets", () => {
  it("video の metadata を読んで duration と resolution を復元する", async () => {
    const createMediaElement = vi.fn((_tag: "video" | "audio") => {
      const element = {
        src: "",
        duration: 12.5,
        videoWidth: 1920,
        videoHeight: 1080,
        preload: "",
        onloadedmetadata: null as null | (() => void),
        onerror: null as null | (() => void),
      };
      Object.defineProperty(element, "src", {
        get: () => "",
        set: () => {
          element.onloadedmetadata?.();
        },
      });
      return element;
    });

    const restored = await restoreWorkspaceAssets([
      {
        path: "public/media/clip.mp4",
        dataUrl: "https://example.com/clip.mp4",
        mimeType: "video/mp4",
        storageObjectKey: "artifacts/u/p/a/files/public/media/clip.mp4",
      },
    ], {
      createMediaElement,
      createMediaId: () => "media-1",
      createFontId: () => "font-1",
    });

    expect(restored.media).toEqual([
      {
        id: "media-1",
        url: "https://example.com/clip.mp4",
        prompt: "clip.mp4",
        duration: 12.5,
        aspectRatio: "1920:1080",
        status: "ready",
        type: "video",
        resolution: { width: 1920, height: 1080 },
        objectKey: "artifacts/u/p/a/files/public/media/clip.mp4",
      },
    ]);
  });

  it("image と font を復元する", async () => {
    const restored = await restoreWorkspaceAssets([
      {
        path: "public/media/poster.png",
        dataUrl: "https://example.com/poster.png",
        mimeType: "image/png",
      },
      {
        path: "public/fonts/ZenMaruGothic.woff2",
        dataUrl: "blob:font-url",
        mimeType: "font/woff2",
      },
    ], {
      createMediaId: () => "media-2",
      createFontId: () => "font-2",
    });

    expect(restored.media).toEqual([
      {
        id: "media-2",
        url: "https://example.com/poster.png",
        prompt: "poster.png",
        duration: 5,
        aspectRatio: "16:9",
        status: "ready",
        type: "image",
        objectKey: undefined,
      },
    ]);
    expect(restored.fonts).toEqual([
      {
        id: "font-2",
        label: "ZenMaruGothic",
        fontFamily: "\"ZenMaruGothic\", sans-serif",
        objectUrl: "blob:font-url",
      },
    ]);
  });
});

describe("getMediaRestoreIdentity", () => {
  it("objectKey があれば objectKey を優先する", () => {
    expect(getMediaRestoreIdentity({
      objectKey: "object-key",
      type: "video",
      url: "https://example.com/a.mp4",
      prompt: "a.mp4",
    })).toBe("object-key");
  });

  it("objectKey がなければ type/url/prompt の複合キーを返す", () => {
    expect(getMediaRestoreIdentity({
      type: "image",
      url: "https://example.com/a.png",
      prompt: "a.png",
    })).toBe("image:https://example.com/a.png:a.png");
  });
});
