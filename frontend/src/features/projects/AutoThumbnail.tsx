"use client";

import type { FirstVideoResponse } from "@/app/api/v1/projects/[projectId]/first-video/route";
import type { Project } from "@/app/api/v1/projects/schema";
import { ImageIcon } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { getAutoThumbnail, saveAutoThumbnail } from "@/features/projects/services/auto-thumbnail-storage";

// 同一セッション内で 1 プロジェクトあたり 1 回だけ試行するためのフラグ Key。
// - 成否にかかわらず attempted としてマーク → 失敗時の連続リトライを防ぐ。
// - 成功時は thumbnail_url が返るので次回以降は生成を試みない (props で判定)。
const attemptedFlagKey = (projectId: string) =>
  `vodai:auto-thumb-attempted:${projectId}`;

// カード同時マウント時に複数の巨大動画を並行ロードするとメモリ / 帯域を圧迫するため、
// module-level Promise チェーンで直列化する (順に 1 プロジェクトずつ処理)。
let generationQueue: Promise<void> = Promise.resolve();
function enqueueGeneration(task: () => Promise<void>): Promise<void> {
  const next = generationQueue.then(() => task().catch(() => {
    // タスク内で処理済み。連鎖チェーンは壊さない。
  }));
  generationQueue = next;
  return next;
}

// 冒頭フレーム抽出。
// - preload="auto" で先頭バイトを取得 → loadedmetadata で duration を得る
// - `min(1.0s, duration * 5%)` にシークすることで、フェードイン初期の真っ黒フレームを避ける
// - crossOrigin="anonymous" 前提 (MinIO が CORS ヘッダを返す構成であること)
async function extractFirstFrameAsBlob(
  src: string,
  signal: AbortSignal,
): Promise<Blob> {
  return await new Promise<Blob>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("aborted"));
      return;
    }

    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";

    let settled = false;

    function onLoadedMetadata() {
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      const seekTo = Math.min(1.0, Math.max(0, duration * 0.05));
      // duration 不明な動画に対しては 0 秒を試行する
      video.currentTime = seekTo;
    }

    function onSeeked() {
      try {
        const canvas = document.createElement("canvas");
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (!w || !h) {
          fail(new Error("video has no dimensions"));
          return;
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          fail(new Error("canvas 2d context unavailable"));
          return;
        }
        ctx.drawImage(video, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              fail(new Error("canvas.toBlob returned null"));
              return;
            }
            succeed(blob);
          },
          "image/jpeg",
          0.85,
        );
      }
      catch (e) {
        // canvas.toBlob が SecurityError を throw する場合 (tainted canvas) もここ
        fail(e);
      }
    }

    function onError() {
      fail(new Error("video load error"));
    }

    function onAbort() {
      fail(new Error("aborted"));
    }

    function cleanup() {
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
      signal.removeEventListener("abort", onAbort);
      video.src = "";
      video.removeAttribute("src");
      try {
        video.load();
      }
      catch {
        // load() が空 src で例外を出すブラウザがあるため無視。
      }
    }

    function succeed(value: Blob) {
      if (settled)
        return;
      settled = true;
      cleanup();
      resolve(value);
    }

    function fail(err: unknown) {
      if (settled)
        return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    }

    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onError);
    signal.addEventListener("abort", onAbort);

    video.src = src;
  });
}

export type AutoThumbnailProps = {
  project: Project
};

export function AutoThumbnail({ project }: AutoThumbnailProps) {
  const [localThumbnailUrl, setLocalThumbnailUrl] = useState<string | null>(null);

  useEffect(() => {
    if (project.thumbnail_url) {
      return;
    }
    // SSR ガード
    if (typeof window === "undefined") {
      return;
    }
    const abort = new AbortController();
    let cancelled = false;
    let objectUrl: string | null = null;

    const showThumbnail = (blob: Blob) => {
      const nextObjectUrl = URL.createObjectURL(blob);
      if (cancelled) {
        URL.revokeObjectURL(nextObjectUrl);
        return;
      }
      objectUrl = nextObjectUrl;
      setLocalThumbnailUrl(nextObjectUrl);
    };

    const markAttempted = () => {
      try {
        window.sessionStorage.setItem(attemptedFlagKey(project.id), "1");
      }
      catch {
        // ignore
      }
    };

    const task = async () => {
      if (cancelled)
        return;

      let firstVideo: FirstVideoResponse;
      try {
        const res = await fetch(
          `/api/v1/projects/${project.id}/first-video`,
          { credentials: "include", signal: abort.signal },
        );
        if (!res.ok) {
          // 404: 動画が未アップロードなど → 静かに終了
          return;
        }
        firstVideo = (await res.json()) as FirstVideoResponse;
      }
      catch {
        return;
      }

      if (cancelled)
        return;

      let blob: Blob;
      try {
        blob = await extractFirstFrameAsBlob(firstVideo.data_url, abort.signal);
      }
      catch {
        return;
      }

      if (cancelled)
        return;

      try {
        await saveAutoThumbnail(project.id, blob);
        showThumbnail(blob);
      }
      catch {
        // IndexedDB が利用できない場合はプレースホルダのままにする。
      }
    };

    const loadOrGenerate = async () => {
      try {
        const localThumbnail = await getAutoThumbnail(project.id);
        if (localThumbnail) {
          markAttempted();
          showThumbnail(localThumbnail);
          return;
        }
      }
      catch {
        // IndexedDB が利用できない場合は生成だけ試行する。
      }

      if (cancelled)
        return;

      // 同セッション内での再試行を抑止。
      try {
        if (window.sessionStorage.getItem(attemptedFlagKey(project.id))) {
          return;
        }
      }
      catch {
        // sessionStorage が使えない環境ではフラグ管理をスキップし、そのまま試行する。
      }

      // 開始直前にフラグを立てる。以降アンマウント / 失敗しても再試行しない。
      markAttempted();
      enqueueGeneration(task);
    };

    void loadOrGenerate();

    return () => {
      cancelled = true;
      abort.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
      setLocalThumbnailUrl(null);
    };
  }, [project.id, project.thumbnail_url]);

  if (project.thumbnail_url) {
    return (
      <Image
        src={project.thumbnail_url}
        alt=""
        fill
        className="object-cover"
        unoptimized
      />
    );
  }

  if (localThumbnailUrl) {
    return (
      <Image
        src={localThumbnailUrl}
        alt=""
        fill
        className="object-cover"
        unoptimized
      />
    );
  }

  return (
    <div className="flex size-full items-center justify-center text-muted-foreground">
      <div className="flex items-center gap-2 text-sm">
        <ImageIcon className="size-4" aria-hidden />
        サムネイル未設定
      </div>
    </div>
  );
}
