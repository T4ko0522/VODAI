import type { MediaItem, TimelineClip, Track } from "../../../types";
import { describe, expect, it } from "vitest";
import { generateTimelineDataFile, parseTimelineDataFile } from "../utils/timeline-data-codegen";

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

describe("generateTimelineDataFile / parseTimelineDataFile", () => {
  it("空クリップ → 生成・パース可能", () => {
    const content = generateTimelineDataFile([], [], [], FPS);
    expect(content).toContain("TIMELINE_DATA_BEGIN");
    expect(content).toContain("TIMELINE_DATA_END");

    const parsed = parseTimelineDataFile(content);
    expect(parsed).not.toBeNull();
    expect(parsed!.clips).toEqual([]);
    expect(parsed!.media).toEqual([]);
    expect(parsed!.fps).toBe(FPS);
  });

  it("round-trip: generate → parse が完全一致", () => {
    const media = [
      makeMedia({ id: "m1", url: "https://example.com/video.mp4", type: "video", duration: 5 }),
      makeMedia({ id: "m2", url: "https://example.com/audio.mp3", type: "audio", duration: 3 }),
    ];
    const tracks = makeTracks(0, 1);
    const clips = [
      makeClip({ id: "c1", mediaId: "m1", trackId: "t1", start: 0, duration: 5 }),
      makeClip({ id: "c2", mediaId: "m2", trackId: "t2", start: 1, duration: 3 }),
    ];

    const content = generateTimelineDataFile(clips, tracks, media, FPS);
    const parsed = parseTimelineDataFile(content);
    expect(parsed).not.toBeNull();

    expect(parsed!.fps).toBe(FPS);
    expect(parsed!.media).toEqual(media);
    expect(parsed!.tracks).toEqual(tracks);
    expect(parsed!.clips).toEqual(clips);
  });

  it("textOverlay の全プロパティが保持される", () => {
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
        color: "#ff0000",
        backgroundColor: "#000000",
        backgroundOpacity: 50,
        textAlign: "center",
        position: { x: 50, y: 30 },
        animation: "fade-in",
      },
    }];

    const content = generateTimelineDataFile(clips, tracks, [], FPS);
    const parsed = parseTimelineDataFile(content);
    expect(parsed).not.toBeNull();

    const parsedClip = parsed!.clips[0];
    expect(parsedClip.textOverlay).toEqual(clips[0].textOverlay);
    expect(parsedClip.textOverlay!.color).toBe("#ff0000");
    expect(parsedClip.textOverlay!.backgroundOpacity).toBe(50);
    expect(parsedClip.textOverlay!.position).toEqual({ x: 50, y: 30 });
    expect(parsedClip.textOverlay!.animation).toBe("fade-in");
  });

  it("effects が保持される", () => {
    const clips: TimelineClip[] = [{
      speed: 1,
      id: "c1",
      mediaId: "m1",
      trackId: "t1",
      start: 0,
      duration: 5,
      offset: 0,
      volume: 0.8,
      effects: {
        brightness: 10,
        contrast: -5,
        saturation: 20,
        hue: 45,
        blur: 2,
        opacity: 80,
      },
      fadeIn: 0.5,
      fadeOut: 1,
    }];

    const content = generateTimelineDataFile(clips, makeTracks(0), [], FPS);
    const parsed = parseTimelineDataFile(content);
    expect(parsed!.clips[0].effects).toEqual(clips[0].effects);
    expect(parsed!.clips[0].fadeIn).toBe(0.5);
    expect(parsed!.clips[0].fadeOut).toBe(1);
    expect(parsed!.clips[0].volume).toBe(0.8);
  });

  it("不正なコンテンツ → null を返す", () => {
    expect(parseTimelineDataFile("random content")).toBeNull();
    expect(parseTimelineDataFile("/* TIMELINE_DATA_BEGIN */\n/* TIMELINE_DATA_END */")).toBeNull();
    expect(parseTimelineDataFile("/* TIMELINE_DATA_BEGIN */\nexport const timelineData = invalid;\n/* TIMELINE_DATA_END */")).toBeNull();
  });
});
