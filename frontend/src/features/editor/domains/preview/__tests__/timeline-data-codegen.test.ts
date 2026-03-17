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

  it("data: URL は空文字に置換される", () => {
    const media = [
      makeMedia({
        id: "m1",
        url: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==",
        type: "image",
      }),
    ];
    const tracks = makeTracks(0);
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "t1" })];

    const content = generateTimelineDataFile(clips, tracks, media, FPS);
    expect(content).not.toContain("data:image");
    expect(content).not.toContain("base64");

    const parsed = parseTimelineDataFile(content);
    expect(parsed).not.toBeNull();
    expect(parsed!.media[0].url).toBe("");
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
  it("text のみ → TextClip import + textOverlay 分岐", () => {
    const code = generateCompositionFile(new Set(["text"]));
    expect(code).toContain("import { TextClip } from \"./components/TextClip\"");
    expect(code).toContain("clip.textOverlay");
    expect(code).not.toContain("VideoClip");
    expect(code).not.toContain("ImageClip");
    expect(code).not.toContain("AudioClip");
  });

  it("video + image → 両方 import、text なし", () => {
    const code = generateCompositionFile(new Set(["video", "image"]));
    expect(code).toContain("import { VideoClip } from \"./components/VideoClip\"");
    expect(code).toContain("import { ImageClip } from \"./components/ImageClip\"");
    expect(code).not.toContain("TextClip");
    expect(code).not.toContain("AudioClip");
    expect(code).toContain("m.type === \"video\"");
    expect(code).toContain("m.type === \"image\"");
  });

  it("全タイプ → 全 import", () => {
    const code = generateCompositionFile(new Set(["video", "image", "audio", "text"]));
    expect(code).toContain("VideoClip");
    expect(code).toContain("ImageClip");
    expect(code).toContain("AudioClip");
    expect(code).toContain("TextClip");
  });

  it("auto-generated コメントが含まれる", () => {
    const code = generateCompositionFile(new Set(["video"]));
    expect(code).toContain("Auto-generated from timeline");
  });

  it("global.css import が含まれる", () => {
    const code = generateCompositionFile(new Set(["video"]));
    expect(code).toContain("./styles/global.css");
  });
});
