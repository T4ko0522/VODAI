import type { MediaItem, TimelineClip, Track } from "../../../types";
import { describe, expect, it } from "vitest";
import { parseRemotionCodeToTimeline } from "../utils/remotion-timeline-parser";
import { generateRemotionCode } from "../utils/timeline-to-remotion-codegen";

const FPS = 30;

function makeTracks(...orders: number[]): Track[] {
  return orders.map((order, i) => ({
    id: `t${i + 1}`,
    name: `Track ${i + 1}`,
    volume: 1,
    order,
  }));
}

function makeMedia(overrides: Partial<MediaItem> & { id: string, url: string, type: MediaItem["type"] }): MediaItem {
  return {
    prompt: "test",
    duration: 5,
    aspectRatio: "16:9",
    status: "ready",
    ...overrides,
  };
}

function makeClip(overrides: Partial<TimelineClip> & { id: string, mediaId: string, trackId: string }): TimelineClip {
  return {
    speed: 1,
    start: 0,
    duration: 5,
    offset: 0,
    volume: 1,
    ...overrides,
  };
}

describe("generateRemotionCode", () => {
  it("空クリップ → デフォルトテンプレートを返す", () => {
    const code = generateRemotionCode([], [], [], FPS);
    expect(code).toContain("Generated from timeline");
    expect(code).toContain("AbsoluteFill");
    expect(code).not.toContain("Sequence");
  });

  it("ビデオクリップ1つ → Sequence + OffthreadVideo", () => {
    const media = [makeMedia({ id: "m1", url: "https://example.com/video.mp4", type: "video" })];
    const tracks = makeTracks(0);
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "t1", start: 0, duration: 5 })];

    const code = generateRemotionCode(clips, tracks, media, FPS);

    expect(code).toContain("OffthreadVideo");
    expect(code).toContain("Sequence");
    expect(code).toContain("src=\"https://example.com/video.mp4\"");
    expect(code).toContain("from={0}");
    expect(code).toContain("durationInFrames={150}");
  });

  it("ビデオクリップ with offset → startFrom を出力", () => {
    const media = [makeMedia({ id: "m1", url: "https://example.com/video.mp4", type: "video" })];
    const tracks = makeTracks(0);
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "t1", start: 0, duration: 5, offset: 2 })];

    const code = generateRemotionCode(clips, tracks, media, FPS);

    expect(code).toContain("startFrom={60}");
  });

  it("オーディオクリップ → Sequence + Audio", () => {
    const media = [makeMedia({ id: "m1", url: "https://example.com/audio.mp3", type: "audio" })];
    const tracks = makeTracks(0);
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "t1", start: 1, duration: 3 })];

    const code = generateRemotionCode(clips, tracks, media, FPS);

    expect(code).toContain("<Audio");
    expect(code).toContain("src=\"https://example.com/audio.mp3\"");
    expect(code).toContain("from={30}");
    expect(code).toContain("durationInFrames={90}");
  });

  it("画像クリップ → Sequence + Img", () => {
    const media = [makeMedia({ id: "m1", url: "https://example.com/image.png", type: "image" })];
    const tracks = makeTracks(0);
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "t1", start: 0, duration: 3 })];

    const code = generateRemotionCode(clips, tracks, media, FPS);

    expect(code).toContain("<Img");
    expect(code).toContain("src=\"https://example.com/image.png\"");
  });

  it("テキストクリップ → Sequence + div", () => {
    const tracks = makeTracks(0);
    const clips: TimelineClip[] = [{
      speed: 1,
      id: "c1",
      mediaId: "",
      trackId: "t1",
      start: 0,
      duration: 2,
      offset: 0,
      volume: 1,
      textOverlay: {
        text: "Hello World",
        fontSize: 48,
        fontFamily: "Inter, sans-serif",
        fontWeight: "bold",
        color: "#ffffff",
        backgroundColor: "#000000",
        backgroundOpacity: 0,
        textAlign: "center",
        position: { x: 50, y: 50 },
        animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
      },
    }];

    const code = generateRemotionCode(clips, tracks, [], FPS);

    expect(code).toContain("Hello World");
    expect(code).toContain("fontSize: 48");
    expect(code).toContain("Sequence");
    expect(code).not.toContain("OffthreadVideo");
  });

  it("複数トラック → order順で出力", () => {
    const media = [
      makeMedia({ id: "m1", url: "https://example.com/a.mp4", type: "video" }),
      makeMedia({ id: "m2", url: "https://example.com/b.mp4", type: "video" }),
    ];
    const tracks = makeTracks(1, 0); // t1=order1, t2=order0
    const clips = [
      makeClip({ id: "c1", mediaId: "m1", trackId: "t1", start: 0, duration: 3 }),
      makeClip({ id: "c2", mediaId: "m2", trackId: "t2", start: 0, duration: 3 }),
    ];

    const code = generateRemotionCode(clips, tracks, media, FPS);

    const posA = code.indexOf("a.mp4");
    const posB = code.indexOf("b.mp4");
    // 内部プレビューと同じく order 昇順。t2 (order 0) → t1 (order 1)
    expect(posB).toBeLessThan(posA);
  });

  it("round-trip: generate → parse → generate が冪等", () => {
    const media = [
      makeMedia({ id: "m1", url: "https://example.com/video.mp4", type: "video", duration: 5 }),
      makeMedia({ id: "m2", url: "https://example.com/audio.mp3", type: "audio", duration: 3 }),
    ];
    const tracks = makeTracks(0, 1);
    const clips = [
      makeClip({ id: "c1", mediaId: "m1", trackId: "t1", start: 0, duration: 5 }),
      makeClip({ id: "c2", mediaId: "m2", trackId: "t2", start: 1, duration: 3 }),
    ];

    const code1 = generateRemotionCode(clips, tracks, media, FPS);
    const parsed = parseRemotionCodeToTimeline(code1, FPS);
    expect(parsed).not.toBeNull();

    const code2 = generateRemotionCode(parsed!.clips, parsed!.tracks, parsed!.media, FPS);
    expect(code2).toBe(code1);
  });
});
