import { describe, expect, it } from "vitest";
import { computeTimelineSignature, parseRemotionCodeToTimeline } from "../remotion-timeline-parser";

describe("parseRemotionCodeToTimeline", () => {
  it("空のコードで null を返す", () => {
    expect(parseRemotionCodeToTimeline("", 30)).toBeNull();
  });

  it("Sequence なしのコードで null を返す", () => {
    expect(parseRemotionCodeToTimeline("<div>hello</div>", 30)).toBeNull();
  });

  it("動画クリップを含む Sequence をパースする", () => {
    const code = `
      <Sequence from={0} durationInFrames={90}>
        <OffthreadVideo src="https://example.com/video.mp4" />
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result).not.toBeNull();
    expect(result!.clips).toHaveLength(1);
    expect(result!.clips[0]!.start).toBe(0);
    expect(result!.clips[0]!.duration).toBe(3); // 90/30
    expect(result!.clips[0]!.trackId).toBe("v1");
    expect(result!.media).toHaveLength(1);
    expect(result!.media[0]!.type).toBe("video");
  });

  it("音声クリップをパースする", () => {
    const code = `
      <Sequence from={0} durationInFrames={60}>
        <Audio src="https://example.com/audio.mp3" />
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result).not.toBeNull();
    expect(result!.clips[0]!.trackId).toBe("a1");
    expect(result!.media[0]!.type).toBe("audio");
  });

  it("画像クリップをパースする", () => {
    const code = `
      <Sequence from={30} durationInFrames={60}>
        <Img src="https://example.com/image.png" />
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result).not.toBeNull();
    expect(result!.clips[0]!.start).toBe(1); // 30/30
    expect(result!.clips[0]!.duration).toBe(2); // 60/30
    expect(result!.media[0]!.type).toBe("image");
  });

  it("テキスト要素をパースする", () => {
    const code = `
      <Sequence from={0} durationInFrames={90}>
        <h1>タイトル</h1>
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result).not.toBeNull();
    expect(result!.clips).toHaveLength(1);
    expect(result!.clips[0]!.textOverlay).toBeDefined();
    expect(result!.clips[0]!.textOverlay!.text).toBe("タイトル");
    expect(result!.clips[0]!.textOverlay!.fontSize).toBe(72); // h1
    expect(result!.clips[0]!.trackId).toBe("t1");
    expect(result!.tracks).toHaveLength(3); // v1, a1, t1
  });

  it("複数の Sequence をパースする", () => {
    const code = `
      <Sequence from={0} durationInFrames={90}>
        <OffthreadVideo src="https://example.com/a.mp4" />
      </Sequence>
      <Sequence from={90} durationInFrames={60}>
        <OffthreadVideo src="https://example.com/b.mp4" />
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result).not.toBeNull();
    expect(result!.clips).toHaveLength(2);
    expect(result!.clips[0]!.start).toBe(0);
    expect(result!.clips[1]!.start).toBe(3); // 90/30
  });

  it("startFrom を offset に変換する", () => {
    const code = `
      <Sequence from={0} durationInFrames={60}>
        <OffthreadVideo src="https://example.com/video.mp4" startFrom={15} />
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result!.clips[0]!.offset).toBe(0.5); // 15/30
  });

  it("src のない要素はスキップする", () => {
    const code = `
      <Sequence from={0} durationInFrames={60}>
        <OffthreadVideo />
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result).toBeNull();
  });

  it("テキストの h2-h6 タグで正しいフォントサイズを設定する", () => {
    const tags = ["h2", "h3", "h4", "h5", "h6"];
    const expectedSizes = [60, 48, 36, 30, 24];

    for (let i = 0; i < tags.length; i++) {
      const code = `
        <Sequence from={0} durationInFrames={30}>
          <${tags[i]}>text</${tags[i]}>
        </Sequence>
      `;
      const result = parseRemotionCodeToTimeline(code, 30);
      expect(result!.clips[0]!.textOverlay!.fontSize).toBe(expectedSizes[i]);
    }
  });

  it("p タグのテキストは normal weight になる", () => {
    const code = `
      <Sequence from={0} durationInFrames={30}>
        <p>段落テキスト</p>
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result!.clips[0]!.textOverlay!.fontWeight).toBe("normal");
  });

  it("同じ URL のメディアを重複させない", () => {
    const code = `
      <Sequence from={0} durationInFrames={30}>
        <OffthreadVideo src="https://example.com/video.mp4" />
      </Sequence>
      <Sequence from={30} durationInFrames={30}>
        <OffthreadVideo src="https://example.com/video.mp4" />
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result!.media).toHaveLength(1);
    expect(result!.clips).toHaveLength(2);
  });

  it("JSX式の src 属性を認識する", () => {
    const code = `
      <Sequence from={0} durationInFrames={30}>
        <OffthreadVideo src={"https://example.com/video.mp4"} />
      </Sequence>
    `;
    const result = parseRemotionCodeToTimeline(code, 30);
    expect(result).not.toBeNull();
    expect(result!.media[0]!.url).toBe("https://example.com/video.mp4");
  });
});

describe("computeTimelineSignature", () => {
  it("同じ入力から同じシグネチャを生成する", () => {
    const media = [{ id: "m1", url: "a.mp4", type: "video" as const, duration: 10, prompt: "", aspectRatio: "16:9", status: "ready" as const }];
    const clips = [{ id: "c1", mediaId: "m1", trackId: "v1", start: 0, duration: 5, offset: 0, speed: 1 }];
    const s1 = computeTimelineSignature("path", media, clips);
    const s2 = computeTimelineSignature("path", media, clips);
    expect(s1).toBe(s2);
  });

  it("異なる入力から異なるシグネチャを生成する", () => {
    const media = [{ id: "m1", url: "a.mp4", type: "video" as const, duration: 10, prompt: "", aspectRatio: "16:9", status: "ready" as const }];
    const clips1 = [{ id: "c1", mediaId: "m1", trackId: "v1", start: 0, duration: 5, offset: 0, speed: 1 }];
    const clips2 = [{ id: "c1", mediaId: "m1", trackId: "v1", start: 1, duration: 5, offset: 0, speed: 1 }];
    expect(computeTimelineSignature("path", media, clips1)).not.toBe(computeTimelineSignature("path", media, clips2));
  });
});
