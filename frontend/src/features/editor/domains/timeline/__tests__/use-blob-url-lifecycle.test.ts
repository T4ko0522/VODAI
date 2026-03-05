import type { MediaItem } from "../../../types";
import { describe, expect, it } from "vitest";
import { countBlobObjectUrls } from "../hooks/use-blob-url-lifecycle";

function createMedia(id: string, url: string): MediaItem {
  return {
    id,
    url,
    prompt: id,
    duration: 1,
    aspectRatio: "16:9",
    status: "ready",
    type: "video",
  };
}

describe("countBlobObjectUrls", () => {
  it("blob URL のみを集計する", () => {
    const media: MediaItem[] = [
      createMedia("a", "blob:1"),
      createMedia("b", "https://example.com/x.mp4"),
      createMedia("c", "blob:2"),
    ];
    const counts = countBlobObjectUrls(media);
    expect(counts.get("blob:1")).toBe(1);
    expect(counts.get("blob:2")).toBe(1);
    expect(counts.has("https://example.com/x.mp4")).toBe(false);
  });

  it("同一 blob URL を参照数でカウントする", () => {
    const media: MediaItem[] = [
      createMedia("a", "blob:same"),
      createMedia("b", "blob:same"),
      createMedia("c", "blob:other"),
    ];
    const counts = countBlobObjectUrls(media);
    expect(counts.get("blob:same")).toBe(2);
    expect(counts.get("blob:other")).toBe(1);
  });
});
