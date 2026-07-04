import type { Marker, MediaItem, TimelineClip, Track } from "../../../types";
import { describe, expect, it } from "vitest";
import { DEFAULT_TEXT_BOX_PADDING, TEXT_LAYER_TYPOGRAPHY } from "../utils/text-overlay-styles";
import { generateClipFile, generateCompositionFile, generateTimelineDataFile, getUsedClipTypes, parseTimelineDataFile } from "../utils/timeline-data-codegen";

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

  it("round-trip: generate → parse で構造情報が保持される", () => {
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
    // timeline-data.ts は構造情報のみ（プロパティは per-clip ファイルが正本）
    for (const pc of parsed!.clips) {
      expect(pc.id).toBeDefined();
      expect(pc.mediaId).toBeDefined();
      expect(pc.trackId).toBeDefined();
      expect(typeof pc.start).toBe("number");
      expect(typeof pc.duration).toBe("number");
      expect(typeof pc.offset).toBe("number");
    }
  });

  it("markers を timeline-data.ts に含めて round-trip できる", () => {
    const markers: Marker[] = [
      { id: "marker-1", time: 1.5, label: "Intro", color: "blue" },
      { id: "marker-2", time: 4, label: "Cut", color: "red" },
    ];

    const content = generateTimelineDataFile([], [], [], FPS, markers);
    const parsed = parseTimelineDataFile(content);

    expect(parsed).not.toBeNull();
    expect(parsed!.markers).toEqual(markers);
  });

  it("timeline-data.ts にはプロパティ情報（textOverlay, speed, effects 等）が含まれない", () => {
    const tracks = makeTracks(0);
    const clips: TimelineClip[] = [{
      speed: 2,
      id: "c1",
      mediaId: "m1",
      trackId: "t1",
      start: 0,
      duration: 5,
      offset: 0,
      volume: 0.8,
      scale: 150,
      effects: { brightness: 10, contrast: 0, saturation: 0, hue: 0, blur: 0, opacity: 100 },
      textOverlay: {
        text: "Hello",
        fontSize: 48,
        fontFamily: "Inter",
        fontWeight: "bold",
        color: "#ff0000",
        backgroundColor: "#000000",
        backgroundOpacity: 50,
        textAlign: "center",
        position: { x: 50, y: 30 },
        animation: { enter: "fade-in", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
      },
    }];

    const content = generateTimelineDataFile(clips, tracks, [], FPS);
    const parsed = parseTimelineDataFile(content);
    expect(parsed).not.toBeNull();

    const pc = parsed!.clips[0]!;
    // 構造情報のみ
    expect(pc.id).toBe("c1");
    expect(pc.start).toBe(0);
    expect(pc.duration).toBe(5);
    // プロパティは含まれない
    expect(pc.textOverlay).toBeUndefined();
    expect(pc.effects).toBeUndefined();
    expect(pc.scale).toBeUndefined();
    expect((pc as Record<string, unknown>).volume).toBeUndefined();
  });

  it("objectKey がある場合は url に file_key (object_key) を埋め込む", () => {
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

    // blob URL / proxy URL は含まれない
    expect(content).not.toContain("blob:");
    expect(content).not.toContain("/api/v1/storage/media?key=");
    // file_key がそのまま url として埋め込まれている
    expect(content).toContain("artifacts/user1/media/video.mp4");

    const parsed = parseTimelineDataFile(content);
    expect(parsed).not.toBeNull();
    expect(parsed!.media[0]!.url).toBe("artifacts/user1/media/video.mp4");
    expect(parsed!.media[0]!.objectKey).toBe("artifacts/user1/media/video.mp4");
    // objectKey なしの media はそのまま
    expect(parsed!.media[1]!.url).toBe("https://example.com/audio.mp3");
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
    expect(parsed!.media[0]!.url).toBe("blob:http://localhost:3000/test-blob");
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
          animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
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

describe("generateClipFile - text", () => {
  it("ストロークと本文に共通組版定数と inset 相当の箱指定を出力する", () => {
    const clip = makeClip({
      id: "text-1",
      mediaId: "",
      trackId: "t1",
      textOverlay: {
        text: "Hello",
        fontSize: 48,
        fontFamily: "Inter",
        fontWeight: "bold",
        color: "#fff",
        backgroundColor: "#000",
        backgroundOpacity: 0,
        textAlign: "center",
        position: { x: 50, y: 50 },
        strokes: [{ color: "#ff0000", width: 4 }],
        animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
      },
    });

    const code = generateClipFile(clip, undefined);

    expect(code).toContain("position: \"absolute\", top: 0, right: 0, bottom: 0, left: 0");
    expect(code).toContain(`display: ${JSON.stringify(TEXT_LAYER_TYPOGRAPHY.display)}`);
    expect(code).toContain(`lineHeight: ${JSON.stringify(TEXT_LAYER_TYPOGRAPHY.lineHeight)}`);
    expect(code).toContain(`letterSpacing: ${JSON.stringify(TEXT_LAYER_TYPOGRAPHY.letterSpacing)}`);
    expect(code).toContain(`whiteSpace: ${JSON.stringify(TEXT_LAYER_TYPOGRAPHY.whiteSpace)}`);
    expect(TEXT_LAYER_TYPOGRAPHY.whiteSpace).toBe("pre");
    expect(code).not.toContain("overflowWrap");
    expect(code).toContain("color: stroke.color");
    expect(code).not.toContain("wordBreak");
    expect(code).not.toContain("color: \"transparent\"");
  });

  it("padding は clipProps.backgroundPaddingX/Y から実行時に導出する (ベイク済みリテラルにしない)", () => {
    const clip = makeClip({
      id: "text-2",
      mediaId: "",
      trackId: "t1",
      textOverlay: {
        text: "Hello",
        fontSize: 48,
        fontFamily: "Inter",
        fontWeight: "bold",
        color: "#fff",
        backgroundColor: "#000",
        backgroundOpacity: 0,
        backgroundPaddingX: 24,
        backgroundPaddingY: 12,
        textAlign: "center",
        position: { x: 50, y: 50 },
        strokes: [{ color: "#ff0000", width: 4 }],
        animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
      },
    });

    const code = generateClipFile(clip, undefined);

    // clipProps に値が保持される (LLM が編集可能な単一ソース)
    expect(code).toContain("\"backgroundPaddingX\": 24");
    expect(code).toContain("\"backgroundPaddingY\": 12");
    // ClipRenderer が clipProps から実行時に padding を導出する
    expect(code).toContain("backgroundPaddingX, backgroundPaddingY");
    expect(code).toContain("const textBoxPadding = backgroundPaddingX == null && backgroundPaddingY == null");
    expect(code).toContain(`? ${JSON.stringify(DEFAULT_TEXT_BOX_PADDING)}`);
    expect(code).toContain(": (backgroundPaddingY ?? fontSize * 0.25) + \"px \" + (backgroundPaddingX ?? fontSize * 0.5) + \"px\"");
    expect(code).toContain("padding: textBoxPadding");
    // ベイク済み px リテラルは含まれない
    expect(code).not.toContain("padding: \"12px 24px\"");
  });

  it("backgroundPaddingX/Y 未指定でも同じ実行時導出コードを出力する", () => {
    const clip = makeClip({
      id: "text-3",
      mediaId: "",
      trackId: "t1",
      textOverlay: {
        text: "Hello",
        fontSize: 48,
        fontFamily: "Inter",
        fontWeight: "bold",
        color: "#fff",
        backgroundColor: "#000",
        backgroundOpacity: 0,
        textAlign: "center",
        position: { x: 50, y: 50 },
        animation: { enter: "none", enterDuration: 0.5, exit: "none", exitDuration: 0.5 },
      },
    });

    const code = generateClipFile(clip, undefined);

    expect(code).not.toContain("\"backgroundPaddingX\"");
    expect(code).toContain("const textBoxPadding = backgroundPaddingX == null && backgroundPaddingY == null");
    expect(code).toContain("padding: textBoxPadding");
  });
});

describe("generateCompositionFile", () => {
  const textClip = { id: "t1", mediaId: "m1", trackId: "v1", start: 0, duration: 5, offset: 0, speed: 1, textOverlay: { text: "Hello", fontSize: 48, fontFamily: "Inter", fontWeight: "bold" as const, color: "#fff", backgroundColor: "#000", backgroundOpacity: 0, textAlign: "center" as const, position: { x: 50, y: 50 }, animation: { enter: "none" as const, enterDuration: 0.5, exit: "none" as const, exitDuration: 0.5 } } };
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

  it("media クリップには track mute を実行時参照する volumeScale を渡す", () => {
    const code = generateCompositionFile([videoClip], [videoMedia]);
    // timelineData.tracks の isMuted を実行時に参照する
    expect(code).toContain("t.isMuted === true");
    expect(code).toContain("volumeScale={mutedTrackIds.has(clip.trackId) ? 0 : 1}");
  });

  it("text のみの場合は volumeScale を渡さない (音声を持たない)", () => {
    const code = generateCompositionFile([textClip], []);
    expect(code).not.toContain("volumeScale=");
  });

  it("media + text 混在でも media クリップにのみ volumeScale を渡す", () => {
    const code = generateCompositionFile([videoClip, textClip], [videoMedia]);
    expect(code).toContain("volumeScale={mutedTrackIds.has(clip.trackId) ? 0 : 1}");
  });
});
