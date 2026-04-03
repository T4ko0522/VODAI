import type { MediaItem, TimelineClip, Track } from "../../../types";
import { describe, expect, it } from "vitest";
import { generateCompositionFile, generateTimelineDataFile, getUsedClipTypes, parseTimelineDataFile } from "../utils/timeline-data-codegen";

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

  it("objectKey がある場合は storage proxy URL に置換される", () => {
    const media = [
      makeMedia({
        id: "m1",
        url: "blob:http://localhost:3000/abc-123",
        type: "video",
        objectKey: "artifacts/user1/media/video.mp4",
      }),
      makeMedia({
        id: "m2",
        url: "https://example.com/audio.mp3",
        type: "audio",
      }),
    ];
    const tracks = makeTracks(0);
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "t1" })];

    const content = generateTimelineDataFile(clips, tracks, media, FPS);

    // blob URL は含まれない
    expect(content).not.toContain("blob:");
    // storage proxy URL に変換されている
    expect(content).toContain("/api/v1/storage/media?key=");
    expect(content).toContain("artifacts");

    const parsed = parseTimelineDataFile(content);
    expect(parsed).not.toBeNull();
    expect(parsed!.media[0].url).toBe("/api/v1/storage/media?key=artifacts%2Fuser1%2Fmedia%2Fvideo.mp4");
    expect(parsed!.media[0].objectKey).toBe("artifacts/user1/media/video.mp4");
    // objectKey なしの media はそのまま
    expect(parsed!.media[1].url).toBe("https://example.com/audio.mp3");
  });

  it("objectKey なしの場合は URL がそのまま保持される", () => {
    const media = [
      makeMedia({
        id: "m1",
        url: "blob:http://localhost:3000/test-blob",
        type: "image",
      }),
    ];
    const tracks = makeTracks(0);
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "t1" })];

    const content = generateTimelineDataFile(clips, tracks, media, FPS);
    const parsed = parseTimelineDataFile(content);
    expect(parsed).not.toBeNull();
    expect(parsed!.media[0].url).toBe("blob:http://localhost:3000/test-blob");
  });

  it("不正なコンテンツ → null を返す", () => {
    expect(parseTimelineDataFile("random content")).toBeNull();
    expect(parseTimelineDataFile("/* TIMELINE_DATA_BEGIN */\n/* TIMELINE_DATA_END */")).toBeNull();
    expect(parseTimelineDataFile("/* TIMELINE_DATA_BEGIN */\nexport const timelineData = invalid;\n/* TIMELINE_DATA_END */")).toBeNull();
  });
});

describe("getUsedClipTypes", () => {
  it("video のみ", () => {
    const media = [makeMedia({ id: "m1", url: "v.mp4", type: "video" })];
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "t1" })];
    const types = getUsedClipTypes(clips, media);
    expect(types).toEqual(new Set(["video"]));
  });

  it("audio + text 混合", () => {
    const media = [makeMedia({ id: "m1", url: "a.mp3", type: "audio" })];
    const clips = [
      makeClip({ id: "c1", mediaId: "m1", trackId: "t1" }),
      makeClip({
        id: "c2",
        mediaId: "",
        trackId: "t1",
        textOverlay: {
          text: "Hi",
          fontSize: 48,
          fontFamily: "Inter",
          fontWeight: "bold",
          color: "#fff",
          backgroundColor: "#000",
          backgroundOpacity: 0,
          textAlign: "center",
          position: { x: 50, y: 50 },
          animation: "none",
        },
      }),
    ];
    const types = getUsedClipTypes(clips, media);
    expect(types).toEqual(new Set(["audio", "text"]));
  });

  it("空クリップ → 空セット", () => {
    const types = getUsedClipTypes([], []);
    expect(types.size).toBe(0);
  });

  it("mediaId が存在しないクリップは無視", () => {
    const clips = [makeClip({ id: "c1", mediaId: "unknown", trackId: "t1" })];
    const types = getUsedClipTypes(clips, []);
    expect(types.size).toBe(0);
  });
});

describe("generateCompositionFile", () => {
  const textClip = { id: "t1", mediaId: "m1", trackId: "v1", start: 0, duration: 5, offset: 0, speed: 1, textOverlay: { text: "Hello", fontSize: 48, fontFamily: "Inter", fontWeight: "bold" as const, color: "#fff", backgroundColor: "#000", backgroundOpacity: 0, textAlign: "center" as const, position: { x: 50, y: 50 }, animation: "none" as const } };
  const videoMedia = { id: "m1", url: "test.mp4", prompt: "", duration: 10, aspectRatio: "16:9", status: "ready" as const, type: "video" as const };
  const videoClip = { id: "v1", mediaId: "m1", trackId: "v1", start: 0, duration: 5, offset: 0, speed: 1 };

  it("text のみ → per-clip import", () => {
    const code = generateCompositionFile([textClip], []);
    expect(code).toContain("Clip_t1");
    expect(code).toContain("./clips/t1");
  });

  it("video → per-clip import", () => {
    const code = generateCompositionFile([videoClip], [videoMedia]);
    expect(code).toContain("Clip_v1");
    expect(code).toContain("./clips/v1");
  });

  it("auto-generated コメントが含まれる", () => {
    const code = generateCompositionFile([videoClip], [videoMedia]);
    expect(code).toContain("Auto-generated from timeline");
  });

  it("global.css import が含まれる", () => {
    const code = generateCompositionFile([videoClip], [videoMedia]);
    expect(code).toContain("./styles/global.css");
  });

  it("空のクリップ → clipComponents が空", () => {
    const code = generateCompositionFile([], []);
    expect(code).toContain("clipComponents");
  });
});
