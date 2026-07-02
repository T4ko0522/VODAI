"use client";

import { useEffect, useState } from "react";

const WAVEFORM_BUCKET_COUNT = 1000;
const WAVEFORM_CACHE_MAX_ENTRIES = 30;
export const WAVEFORM_MAX_BYTES = 50 * 1024 * 1024;

export type WaveformData = {
  peaks: Float32Array
  duration: number
};

// 確定した結果のみを保持する LRU キャッシュ。値が null なのは「50MB 上限超過で意図的にスキップした」ケースのみで、
// 一過性の失敗（fetch/decode エラー）はここに保存しない（再試行可能にするため）。
const waveformCache = new Map<string, WaveformData | null>();
// 同一 mediaId への同時呼び出しをデコード完了まで束ねるための in-flight プロミス。結果確定後は必ず削除する。
const pendingWaveformPromises = new Map<string, Promise<WaveformData | null>>();

type DecodeResult
  = | { kind: "ok", data: WaveformData }
    | { kind: "oversized" }
    | { kind: "error" };

function getAudioContextCtor(): typeof AudioContext | undefined {
  const audioWindow = window as Window & typeof globalThis & {
    webkitAudioContext?: typeof AudioContext
  };
  return audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
}

async function decodeWaveform(url: string): Promise<DecodeResult> {
  try {
    const response = await fetch(url);
    const contentLength = response.headers.get("content-length");
    if (contentLength && Number(contentLength) > WAVEFORM_MAX_BYTES)
      return { kind: "oversized" };

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > WAVEFORM_MAX_BYTES)
      return { kind: "oversized" };

    const AudioContextCtor = getAudioContextCtor();
    if (!AudioContextCtor)
      return { kind: "error" };

    const audioContext = new AudioContextCtor();
    let audioBuffer: AudioBuffer;
    try {
      audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
    }
    finally {
      await audioContext.close?.();
    }

    const peaks = new Float32Array(WAVEFORM_BUCKET_COUNT);
    const channelCount = audioBuffer.numberOfChannels;
    const sampleCount = audioBuffer.length;
    const samplesPerBucket = Math.max(1, Math.ceil(sampleCount / WAVEFORM_BUCKET_COUNT));
    const channels = Array.from({ length: channelCount }, (_, index) => audioBuffer.getChannelData(index));

    for (let bucketIndex = 0; bucketIndex < WAVEFORM_BUCKET_COUNT; bucketIndex++) {
      const start = bucketIndex * samplesPerBucket;
      const end = Math.min(sampleCount, start + samplesPerBucket);
      let peak = 0;

      for (let sampleIndex = start; sampleIndex < end; sampleIndex++) {
        for (const channel of channels) {
          peak = Math.max(peak, Math.abs(channel[sampleIndex] ?? 0));
        }
      }

      peaks[bucketIndex] = peak;
    }

    return { kind: "ok", data: { peaks, duration: audioBuffer.duration } };
  }
  catch (error) {
    console.warn("Failed to decode waveform peaks", error);
    return { kind: "error" };
  }
}

function touchWaveformCache(mediaId: string, data: WaveformData | null): void {
  waveformCache.delete(mediaId);
  waveformCache.set(mediaId, data);
  if (waveformCache.size > WAVEFORM_CACHE_MAX_ENTRIES) {
    const oldestKey = waveformCache.keys().next().value;
    if (oldestKey !== undefined)
      waveformCache.delete(oldestKey);
  }
}

export function getWaveformData(mediaId: string, url: string): Promise<WaveformData | null> {
  if (waveformCache.has(mediaId)) {
    const cached = waveformCache.get(mediaId) ?? null;
    // アクセス順を最新化する（LRU）
    touchWaveformCache(mediaId, cached);
    return Promise.resolve(cached);
  }

  const pending = pendingWaveformPromises.get(mediaId);
  if (pending)
    return pending;

  const promise = decodeWaveform(url).then((result) => {
    pendingWaveformPromises.delete(mediaId);

    // 一過性失敗はキャッシュに残さず、次回呼び出しで再試行できるようにする
    if (result.kind === "error")
      return null;

    const data = result.kind === "ok" ? result.data : null;
    touchWaveformCache(mediaId, data);
    return data;
  });

  pendingWaveformPromises.set(mediaId, promise);
  return promise;
}

export function __clearWaveformPeaksCacheForTests(): void {
  waveformCache.clear();
  pendingWaveformPromises.clear();
}

export function useWaveformPeaks(mediaId: string | undefined, url: string | undefined, enabled: boolean): WaveformData | null {
  const [waveformData, setWaveformData] = useState<WaveformData | null>(null);

  useEffect(() => {
    if (!mediaId || !url || !enabled) {
      // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect -- URL/表示設定が無効になったら前回の波形を即座に消す
      setWaveformData(null);
      return;
    }

    let isCancelled = false;
    getWaveformData(mediaId, url).then((nextWaveformData) => {
      if (!isCancelled) {
        setWaveformData(nextWaveformData);
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [enabled, mediaId, url]);

  return waveformData;
}
