"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip } from "../../../types";
import type { WorkspaceFile } from "../state/workspace-store";

import { useEffect } from "react";
import { decodeTextOverlay } from "../../../codecs/text-overlay-codec";
import { computeTimelineSignature, parseRemotionCodeToTimeline } from "../../preview/utils/remotion-timeline-parser";
import { clipFilePath, computeDataSignature, parseClipProps, parseTimelineDataFile } from "../../preview/utils/timeline-data-codegen";

const DATA_PATH = "src/timeline-data.ts";

async function refreshSignedUrlsForMedia(media: MediaItem[]): Promise<MediaItem[]> {
  const targets = media.filter(m => !!m.objectKey);
  if (targets.length === 0)
    return media;
  try {
    const res = await fetch("/api/v1/storage/signed-urls", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ object_keys: targets.map(m => m.objectKey!) }),
    });
    if (!res.ok)
      return media;
    const json = await res.json() as { items: { object_key: string, url: string | null }[] };
    const urlByKey = new Map(json.items.map(i => [i.object_key, i.url]));
    return media.map((m) => {
      if (!m.objectKey)
        return m;
      const url = urlByKey.get(m.objectKey);
      return url ? { ...m, url } : m;
    });
  }
  catch {
    return media;
  }
}

export type ApplyWorkspaceToTimelineParams = {
  workspaceFiles: Map<string, WorkspaceFile>
  fps: number
  setMedia: React.Dispatch<React.SetStateAction<MediaItem[]>>
  setTimelineClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  resetCurrentTime: () => void
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
};

/**
 * workspace ファイルを parse して timeline state に反映する。
 * LLM チャット応答後やデバッグエディタの「反映」ボタンから呼ばれる。
 */
export function applyWorkspaceToTimeline({
  workspaceFiles,
  fps,
  setMedia,
  setTimelineClips,
  resetCurrentTime,
  lastAppliedSignatureRef,
}: ApplyWorkspaceToTimelineParams): void {
  // Priority 1: Parse structured timeline-data.ts (lossless)
  const dataFile = workspaceFiles.get(DATA_PATH);
  if (dataFile?.content) {
    const parsed = parseTimelineDataFile(dataFile.content);
    if (parsed && parsed.clips.length > 0) {
      const clipFileSignatures = parsed.clips.map((clip) => {
        const f = workspaceFiles.get(clipFilePath(clip.id));
        return f?.content ?? "";
      }).join("|");
      const signature = computeDataSignature(parsed.media, parsed.clips) + clipFileSignatures;
      if (lastAppliedSignatureRef.current === signature)
        return;

      lastAppliedSignatureRef.current = signature;

      const mergedClips = parsed.clips.map((clip) => {
        const clipFile = workspaceFiles.get(clipFilePath(clip.id));
        if (!clipFile?.content)
          return { ...clip, speed: 1 };
        const props = parseClipProps(clipFile.content);
        if (!props)
          return { ...clip, speed: 1 };

        const merged: TimelineClip = {
          ...clip,
          speed: typeof props.speed === "number" ? props.speed : 1,
          scale: typeof props.scale === "number" ? props.scale : undefined,
          volume: typeof props.volume === "number" ? props.volume : undefined,
          freezeAt: typeof props.freezeAt === "number" ? props.freezeAt : undefined,
        };

        const overlay = decodeTextOverlay(props);
        if (overlay) {
          merged.textOverlay = overlay;
        }
        return merged;
      });

      setMedia(parsed.media);
      setTimelineClips(mergedClips);
      resetCurrentTime();
      void refreshSignedUrlsForMedia(parsed.media).then((refreshedMedia) => {
        if (refreshedMedia !== parsed.media) {
          setMedia(refreshedMedia);
        }
      });
      return;
    }

    if (parsed && parsed.clips.length === 0 && parsed.media.length > 0) {
      // 全クリップ削除が保存された timeline-data。クリップは無いが
      // メディアライブラリは復元する (このパスは ⑳ で空 timeline が
      // 永続化可能になったことで初めて到達する)。
      //
      // signature は非空パス (computeDataSignature + clipFileSignatures) と
      // 同じ形。clips=[] では clip 部分が空文字なので base のみとなり、
      // syncTimelineToCode が空同期時に保存する値と一致して相互発火しない。
      // 空状態で共有 ref を非 null 化しても、useTimelineToCodeSync の
      // 初期化判定は専用の hasSyncedNonEmptyRef に分離済みのため安全。
      const signature = computeDataSignature(parsed.media, []);
      if (lastAppliedSignatureRef.current === signature)
        return;

      lastAppliedSignatureRef.current = signature;
      // setTimelineClips / resetCurrentTime は呼ばない: clips はマウント時点で
      // 空であり、編集途中の適用でユーザー操作を巻き戻さないため。
      setMedia(parsed.media);
      void refreshSignedUrlsForMedia(parsed.media).then((refreshedMedia) => {
        if (refreshedMedia !== parsed.media) {
          setMedia(refreshedMedia);
        }
      });
      // Priority 2 (JSX パース) は空 Composition から何も得られないためスキップ
      return;
    }
  }

  // Priority 2: Fallback — parse JSX from Composition.tsx (legacy/manual edits)
  const jsxCandidates = [
    "src/Root.tsx",
    "src/Composition.tsx",
    "src/index.tsx",
  ];
  for (const path of workspaceFiles.keys()) {
    if (path.startsWith("src/") && (path.endsWith(".tsx") || path.endsWith(".jsx"))) {
      if (!jsxCandidates.includes(path))
        jsxCandidates.push(path);
    }
  }

  for (const path of jsxCandidates) {
    const file = workspaceFiles.get(path);
    if (!file?.content)
      continue;
    if (!file.content.includes("remotion"))
      continue;

    const parsed = parseRemotionCodeToTimeline(file.content, fps);
    if (!parsed)
      continue;

    const signature = computeTimelineSignature(path, parsed.media, parsed.clips);
    if (lastAppliedSignatureRef.current === signature)
      return;

    lastAppliedSignatureRef.current = signature;
    setMedia(parsed.media);
    setTimelineClips(parsed.clips);
    resetCurrentTime();
    return;
  }
}

type UseWorkspaceRemotionSyncParams = {
  activeFilePath: string | null
  workspaceFiles: Map<string, WorkspaceFile>
  fps: number
  setMedia: React.Dispatch<React.SetStateAction<MediaItem[]>>
  setTimelineClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  resetCurrentTime: () => void
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
};

/**
 * 初回 hydration 時に workspace → timeline 復元を行う hook。
 * 通常の編集中は自動同期せず、LLM チャットやデバッグエディタから明示的に
 * applyWorkspaceToTimeline() を呼ぶ。
 */
export function useWorkspaceRemotionSync({
  activeFilePath: _activeFilePath,
  workspaceFiles,
  fps,
  setMedia,
  setTimelineClips,
  resetCurrentTime,
  lastAppliedSignatureRef,
}: UseWorkspaceRemotionSyncParams): void {
  useEffect(() => {
    applyWorkspaceToTimeline({
      workspaceFiles,
      fps,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });
  }, [fps, resetCurrentTime, setMedia, setTimelineClips, workspaceFiles, lastAppliedSignatureRef]);
}
