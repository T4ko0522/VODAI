// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __clearWaveformPeaksCacheForTests, getWaveformData, WAVEFORM_MAX_BYTES } from "../use-waveform-peaks";

const channelData = new Float32Array([0, 0.5, -0.25, 1, -0.75, 0.2]);
const decodeAudioData = vi.fn(async () => ({
  duration: 6,
  length: channelData.length,
  numberOfChannels: 1,
  getChannelData: () => channelData,
}));
const close = vi.fn(async () => {});

class MockAudioContext {
  decodeAudioData = decodeAudioData;
  close = close;
}

beforeEach(() => {
  __clearWaveformPeaksCacheForTests();
  decodeAudioData.mockClear();
  close.mockClear();
  vi.stubGlobal("fetch", vi.fn(async () => ({
    headers: new Headers({ "content-length": "8" }),
    arrayBuffer: async () => new ArrayBuffer(8),
  })));
  vi.stubGlobal("AudioContext", MockAudioContext);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getWaveformData", () => {
  it("1000 バケットのピーク配列を計算する", async () => {
    const data = await getWaveformData("media-1", "https://example.com/audio.wav");

    expect(data?.duration).toBe(6);
    expect(data?.peaks).toBeInstanceOf(Float32Array);
    expect(data?.peaks).toHaveLength(1000);
    expect(Array.from(data!.peaks.slice(0, 6))).toEqual(expect.arrayContaining([
      expect.closeTo(0),
      expect.closeTo(0.5),
      expect.closeTo(0.25),
      expect.closeTo(1),
      expect.closeTo(0.75),
      expect.closeTo(0.2),
    ]));
  });

  it("同じ mediaId は URL が変わってもキャッシュを使い decode を再実行しない", async () => {
    const first = await getWaveformData("media-1", "https://example.com/audio.wav");
    const second = await getWaveformData("media-1", "https://cdn.example.com/audio.wav");

    expect(first).toBe(second);
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("Content-Length が上限を超える場合は body を読まずに null にフォールバックする", async () => {
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(8));
    vi.stubGlobal("fetch", vi.fn(async () => ({
      headers: new Headers({ "content-length": String(WAVEFORM_MAX_BYTES + 1) }),
      arrayBuffer,
    })));

    await expect(getWaveformData("large-media", "https://example.com/large.mp4")).resolves.toBeNull();
    expect(arrayBuffer).not.toHaveBeenCalled();
    expect(decodeAudioData).not.toHaveBeenCalled();
  });

  it("Content-Length が無い場合も取得後サイズが上限を超えたら null にフォールバックする", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      headers: new Headers(),
      arrayBuffer: async () => new ArrayBuffer(WAVEFORM_MAX_BYTES + 1),
    })));

    await expect(getWaveformData("large-media", "https://example.com/large.mp4")).resolves.toBeNull();
    expect(decodeAudioData).not.toHaveBeenCalled();
  });

  it("decode 失敗時は null にフォールバックする", async () => {
    decodeAudioData.mockRejectedValueOnce(new Error("decode failed"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(getWaveformData("broken-media", "https://example.com/broken.wav")).resolves.toBeNull();
    expect(close).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();

    warn.mockRestore();
  });
});
