"use client";

import { useEffect, useState } from "react";

const WAVEFORM_BUCKET_COUNT = 1000;
const WAVEFORM_CACHE_MAX_ENTRIES = 30;
export const WAVEFORM_MAX_BYTES = 50 * 1024 * 1024;

export type WaveformData = {
  peaks: Float32Array
  duration: number
};

const waveformCache = new Map<string, Promise<WaveformData | null>>();

function getAudioContextCtor(): typeof AudioContext | undefined {
  const audioWindow = window as Window & typeof globalThis & {
    webkitAudioContext?: typeof AudioContext
  };
  return audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
}

async function decodeWaveform(url: string): Promise<WaveformData | null> {
  try {
    const response = await fetch(url);
    const contentLength = response.headers.get("content-length");
    if (contentLength && Number(contentLength) > WAVEFORM_MAX_BYTES)
      return null;

    const arrayBuffer = await response.arrayBuffer();
    if (arrayBuffer.byteLength > WAVEFORM_MAX_BYTES)
      return null;

    const AudioContextCtor = getAudioContextCtor();
    if (!AudioContextCtor)
      return null;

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

    return { peaks, duration: audioBuffer.duration };
  }
  catch (error) {
    console.warn("Failed to decode waveform peaks", error);
    return null;
  }
}

export function getWaveformData(mediaId: string, url: string): Promise<WaveformData | null> {
  const cached = waveformCache.get(mediaId);
  if (cached) {
    waveformCache.delete(mediaId);
    waveformCache.set(mediaId, cached);
    return cached;
  }

  const promise = decodeWaveform(url);
  waveformCache.set(mediaId, promise);
  if (waveformCache.size > WAVEFORM_CACHE_MAX_ENTRIES) {
    const oldestKey = waveformCache.keys().next().value;
    if (oldestKey !== undefined)
      waveformCache.delete(oldestKey);
  }
  return promise;
}

export function __clearWaveformPeaksCacheForTests(): void {
  waveformCache.clear();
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
