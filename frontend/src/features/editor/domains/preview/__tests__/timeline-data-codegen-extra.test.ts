import type { Marker, MediaItem, TimelineClip, Track } from "../../../types";
import { describe, expect, it } from "vitest";
import { clipFilePath, computeDataSignature, computeTimelineWriteSignature, generateClipFile, migrateLegacyClipFile, parseClipProps, patchClipPropsBlock } from "../utils/timeline-data-codegen";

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

function makeTrack(overrides: Partial<Track> & { id: string }): Track {
  return {
    name: "Track",
    order: 0,
    ...overrides,
  };
}

describe("clipFilePath", () => {
  it("clipId からファイルパスを生成する", () => {
    expect(clipFilePath("clip-1")).toBe("src/clips/clip-1.tsx");
  });
});

describe("generateClipFile / parseClipProps", () => {
  it("video clip → props を round-trip できる", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", speed: 1.5, scale: 120, volume: 0.8 });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const content = generateClipFile(clip, media);

    expect(content).toContain("Type: video");
    expect(content).toContain("CLIP_PROPS_BEGIN");

    const props = parseClipProps(content);
    expect(props).not.toBeNull();
    expect(props!.speed).toBe(1.5);
    expect(props!.scale).toBe(120);
    expect(props!.volume).toBe(0.8);
  });

  it("image clip → scale を保持する", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", scale: 200 });
    const media = makeMedia({ id: "m1", url: "test.png", type: "image" });
    const content = generateClipFile(clip, media);

    expect(content).toContain("Type: image");

    const props = parseClipProps(content);
    expect(props!.scale).toBe(200);
  });

  it("audio clip → volume を保持する", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "a1", volume: 0.5 });
    const media = makeMedia({ id: "m1", url: "test.mp3", type: "audio" });
    const content = generateClipFile(clip, media);

    expect(content).toContain("Type: audio");

    const props = parseClipProps(content);
    expect(props!.volume).toBe(0.5);
  });

  it("video clip の clipProps には track mute をベイクせず clip 本来の volume を保持する", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", volume: 0.5 });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const content = generateClipFile(clip, media);

    const props = parseClipProps(content);
    expect(props!.volume).toBe(0.5);
    // track mute は Composition から渡される volumeScale で実行時に掛ける
    expect(content).toContain("volumeScale ?? 1");
  });

  it("audio clip の clipProps には track mute をベイクせず clip 本来の volume を保持する", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "a1", volume: 0.5 });
    const media = makeMedia({ id: "m1", url: "test.mp3", type: "audio" });
    const content = generateClipFile(clip, media);

    const props = parseClipProps(content);
    expect(props!.volume).toBe(0.5);
    expect(content).toContain("volumeScale ?? 1");
  });

  it("text clip → textOverlay の props を保持する", () => {
    const clip: TimelineClip = {
      speed: 1,
      id: "c1",
      mediaId: "",
      trackId: "t1",
      start: 0,
      duration: 3,
      offset: 0,
      textOverlay: {
        text: "Hello",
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
    };
    const content = generateClipFile(clip, undefined);

    expect(content).toContain("Type: text");

    const props = parseClipProps(content);
    expect(props).not.toBeNull();
    expect(props!.text).toBe("Hello");
    expect(props!.fontSize).toBe(48);
  });

  it("media が undefined の場合は video にフォールバックする", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1" });
    const content = generateClipFile(clip, undefined);
    expect(content).toContain("Type: video");
  });

  it("不正なコンテンツ → parseClipProps は null を返す", () => {
    expect(parseClipProps("random content")).toBeNull();
    expect(parseClipProps("/* CLIP_PROPS_BEGIN */\n/* CLIP_PROPS_END */")).toBeNull();
    expect(parseClipProps("/* CLIP_PROPS_BEGIN */\nexport const clipProps = {invalid;\n/* CLIP_PROPS_END */")).toBeNull();
  });

  it("video clip の freezeAt を保持する", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", freezeAt: 2.5 });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const content = generateClipFile(clip, media);

    const props = parseClipProps(content);
    expect(props!.freezeAt).toBe(2.5);
  });

  it("freezeAt が undefined の場合は null になる", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1" });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const content = generateClipFile(clip, media);

    const props = parseClipProps(content);
    expect(props!.freezeAt).toBeNull();
  });
});

describe("computeDataSignature", () => {
  it("同じ入力で同じ値を返す", () => {
    const media = [makeMedia({ id: "m1", url: "a.mp4", type: "video" })];
    const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "v1" })];
    const s1 = computeDataSignature(media, clips);
    const s2 = computeDataSignature(media, clips);
    expect(s1).toBe(s2);
  });

  it("異なるクリップで異なる値を返す", () => {
    const media = [makeMedia({ id: "m1", url: "a.mp4", type: "video" })];
    const clips1 = [makeClip({ id: "c1", mediaId: "m1", trackId: "v1", start: 0 })];
    const clips2 = [makeClip({ id: "c1", mediaId: "m1", trackId: "v1", start: 1 })];
    expect(computeDataSignature(media, clips1)).not.toBe(computeDataSignature(media, clips2));
  });

  it("objectKey がある場合は URL の代わりに使われる", () => {
    const media1 = [makeMedia({ id: "m1", url: "blob:abc", type: "video", objectKey: "key1" })];
    const media2 = [makeMedia({ id: "m1", url: "blob:xyz", type: "video", objectKey: "key1" })];
    // URL が違っても objectKey が同じなら同じシグネチャ
    expect(computeDataSignature(media1, [])).toBe(computeDataSignature(media2, []));
  });
});

describe("computeTimelineWriteSignature", () => {
  const media = [makeMedia({ id: "m1", url: "a.mp4", type: "video" })];
  const clips = [makeClip({ id: "c1", mediaId: "m1", trackId: "v1" })];
  const tracks = [makeTrack({ id: "v1", isMuted: false, isLocked: false })];
  const markers: Marker[] = [{ id: "marker-1", time: 1, label: "A", color: "blue" }];

  it("markers の変更を署名に含める", () => {
    const changedMarkers: Marker[] = [{ id: "marker-1", time: 2, label: "A", color: "blue" }];

    expect(
      computeTimelineWriteSignature(media, clips, tracks, markers),
    ).not.toBe(
      computeTimelineWriteSignature(media, clips, tracks, changedMarkers),
    );
  });

  it("track の mute / lock / order を署名に含める", () => {
    const changedTracks = [makeTrack({ id: "v1", order: 1, isMuted: true, isLocked: true })];

    expect(
      computeTimelineWriteSignature(media, clips, tracks, markers),
    ).not.toBe(
      computeTimelineWriteSignature(media, clips, changedTracks, markers),
    );
  });

  it("apply 側の computeDataSignature は markers / tracks の変更に影響されない", () => {
    expect(computeDataSignature(media, clips)).toBe(computeDataSignature(media, clips));
  });
});

describe("patchClipPropsBlock", () => {
  it("既存のレンダラ本体を保持しつつ CLIP_PROPS ブロックだけ差し替える", () => {
    const baseClip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", speed: 1.0, scale: 100 });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const original = generateClipFile(baseClip, media);
    // LLM がレンダラ本体に "CUSTOM_RENDERER_MARKER" を入れたと仮定
    const customized = original.replace("export const ClipRenderer", "// CUSTOM_RENDERER_MARKER\nexport const ClipRenderer");

    // timeline 側で speed が変わった
    const newClip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", speed: 2.5, scale: 150 });
    const newGenerated = generateClipFile(newClip, media);

    const patched = patchClipPropsBlock(customized, newGenerated);

    expect(patched).not.toBeNull();
    // カスタムマーカは保持される
    expect(patched).toContain("CUSTOM_RENDERER_MARKER");
    // clipProps は新しい値に差し替わっている
    const patchedProps = parseClipProps(patched!);
    expect(patchedProps?.speed).toBe(2.5);
    expect(patchedProps?.scale).toBe(150);
  });

  it("既存にマーカが無い場合は null を返す", () => {
    const fullyCustom = "// 完全にカスタムなファイル (マーカ無し)\nexport const ClipRenderer = () => null;";
    const baseClip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1" });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const generated = generateClipFile(baseClip, media);

    expect(patchClipPropsBlock(fullyCustom, generated)).toBeNull();
  });

  it("新生成側にマーカが無い場合は null を返す", () => {
    const baseClip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1" });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const existing = generateClipFile(baseClip, media);
    const malformed = "// マーカ無しの new content";

    expect(patchClipPropsBlock(existing, malformed)).toBeNull();
  });
});

describe("migrateLegacyClipFile", () => {
  // volumeScale 導入前の旧テンプレートを再現する (renderer 本体のみが対象。
  // CLIP_PROPS の値は sync で毎回パッチされるため一致比較に含まれない)
  function toLegacy(content: string): string {
    return content
      .replace("({ src, startFrom, fps, volumeScale })", "({ src, startFrom, fps })")
      .replace("({ src, startFrom, volumeScale })", "({ src, startFrom })")
      .replace("volume={volume * (volumeScale ?? 1)}", "volume={volume}");
  }

  it("未カスタムの旧テンプレート video ファイルを最新テンプレートへ移行する", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", volume: 0.8 });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const generated = generateClipFile(clip, media);
    const legacy = toLegacy(generated);
    expect(legacy).not.toBe(generated);

    expect(migrateLegacyClipFile(legacy, generated)).toBe(generated);
  });

  it("未カスタムの旧テンプレート audio ファイルを最新テンプレートへ移行する", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", volume: 0.5 });
    const media = makeMedia({ id: "m1", url: "test.mp3", type: "audio" });
    const generated = generateClipFile(clip, media);
    const legacy = toLegacy(generated);
    expect(legacy).not.toBe(generated);

    expect(migrateLegacyClipFile(legacy, generated)).toBe(generated);
  });

  it("clipProps の値が古くてもレンダラ本体が旧テンプレートなら移行する", () => {
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const oldPropsClip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", volume: 0 });
    const newPropsClip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", volume: 0.9 });
    const legacy = toLegacy(generateClipFile(oldPropsClip, media));
    const generated = generateClipFile(newPropsClip, media);

    expect(migrateLegacyClipFile(legacy, generated)).toBe(generated);
  });

  it("レンダラ本体がカスタムされたファイルは移行せず null を返す", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1" });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const generated = generateClipFile(clip, media);
    const customized = toLegacy(generated).replace("objectFit: \"cover\"", "objectFit: \"contain\"");

    expect(migrateLegacyClipFile(customized, generated)).toBeNull();
  });

  it("最新テンプレートのファイルは移行対象にしない (再書き込みしない)", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1" });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const generated = generateClipFile(clip, media);

    expect(migrateLegacyClipFile(generated, generated)).toBeNull();
  });

  it("volumeScale を含まないテンプレート (image) は移行対象外", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1", scale: 100 });
    const media = makeMedia({ id: "m1", url: "test.png", type: "image" });
    const generated = generateClipFile(clip, media);

    expect(migrateLegacyClipFile(generated, generated)).toBeNull();
  });

  it("CLIP_PROPS マーカが無いファイルは移行しない", () => {
    const clip = makeClip({ id: "c1", mediaId: "m1", trackId: "v1" });
    const media = makeMedia({ id: "m1", url: "test.mp4", type: "video" });
    const generated = generateClipFile(clip, media);

    expect(migrateLegacyClipFile("// fully custom, no markers", generated)).toBeNull();
  });
});
