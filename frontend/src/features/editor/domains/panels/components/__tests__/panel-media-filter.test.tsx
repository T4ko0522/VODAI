// @vitest-environment jsdom
import type { MediaItem } from "../../../../types";
import { describe, expect, it } from "vitest";

/**
 * PanelMedia のフィルタリングロジックを純粋関数として検証する。
 * コンポーネント内の useMemo と同じフィルタ処理を抽出してテスト。
 */
type MediaFilterType = "all" | "video" | "image" | "audio";

function filterMedia(media: MediaItem[], filter: MediaFilterType): MediaItem[] {
  if (filter === "all")
    return media;
  return media.filter(m => m.type === filter);
}

const videoItem: MediaItem = {
  id: "video-1",
  url: "https://example.com/video.mp4",
  prompt: "test video",
  duration: 10,
  aspectRatio: "16:9",
  status: "ready",
  type: "video",
};

const imageItem: MediaItem = {
  id: "image-1",
  url: "https://example.com/image.png",
  prompt: "test image",
  duration: 5,
  aspectRatio: "16:9",
  status: "ready",
  type: "image",
};

const audioItem: MediaItem = {
  id: "audio-1",
  url: "https://example.com/audio.mp3",
  prompt: "test audio",
  duration: 30,
  aspectRatio: "16:9",
  status: "ready",
  type: "audio",
};

const allMedia = [videoItem, imageItem, audioItem];

describe("メディアフィルタリングロジック", () => {
  it("all フィルタで全メディアを返す", () => {
    const result = filterMedia(allMedia, "all");
    expect(result).toHaveLength(3);
    expect(result).toEqual(allMedia);
  });

  it("video フィルタで動画のみ返す", () => {
    const result = filterMedia(allMedia, "video");
    expect(result).toHaveLength(1);
    expect(result[0]!.type).toBe("video");
    expect(result[0]!.id).toBe("video-1");
  });

  it("image フィルタで画像のみ返す", () => {
    const result = filterMedia(allMedia, "image");
    expect(result).toHaveLength(1);
    expect(result[0]!.type).toBe("image");
    expect(result[0]!.id).toBe("image-1");
  });

  it("audio フィルタで音声のみ返す", () => {
    const result = filterMedia(allMedia, "audio");
    expect(result).toHaveLength(1);
    expect(result[0]!.type).toBe("audio");
    expect(result[0]!.id).toBe("audio-1");
  });

  it("該当するメディアがない場合は空配列を返す", () => {
    const videoOnly = [videoItem];
    const result = filterMedia(videoOnly, "audio");
    expect(result).toHaveLength(0);
  });

  it("空のメディアリストに対してフィルタを適用しても空配列を返す", () => {
    expect(filterMedia([], "all")).toHaveLength(0);
    expect(filterMedia([], "video")).toHaveLength(0);
  });

  it("同一タイプが複数ある場合すべて返す", () => {
    const twoVideos = [
      videoItem,
      { ...videoItem, id: "video-2", prompt: "second video" },
      imageItem,
    ];
    const result = filterMedia(twoVideos, "video");
    expect(result).toHaveLength(2);
    expect(result.every(m => m.type === "video")).toBe(true);
  });
});
