"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip } from "../../../types";
import type { WorkspaceFile } from "../state/workspace-store";

import { useEffect } from "react";
import { decodeTextOverlay } from "../../../codecs/text-overlay-codec";
import { computeTimelineSignature, parseRemotionCodeToTimeline } from "../../preview/utils/remotion-timeline-parser";
import { clipFilePath, computeDataSignature, parseClipProps, parseTimelineDataFile } from "../../preview/utils/timeline-data-codegen";
import { useWorkspaceStore } from "../state/workspace-store";

const DATA_PATH = "src/timeline-data.ts";

const MIME_MAP: Record<string, string> = {
  video: "video/mp4",
  audio: "audio/mpeg",
  image: "image/jpeg",
};

/**
 * objectKey を持つメディアのワークスペースバイナリエントリを再構築する。
 * ロード後に workspace FS にエントリがない場合のみ作成する。
 */
function ensureStorageMediaEntries(media: MediaItem[]): void {
  const store = useWorkspaceStore.getState();
  for (const m of media) {
    if (!m.objectKey)
      continue;
    const subDir = m.type === "audio" ? "audio" : "media";
    const segments = m.objectKey.split("/");
    const fileName = segments[segments.length - 1] ?? m.id;
    const wsPath = `public/${subDir}/${fileName}`;
    if (!store.files.has(wsPath)) {
      store.createBinaryFile(wsPath, m.url, MIME_MAP[m.type] ?? "application/octet-stream", m.objectKey);
    }
  }
}

/**
 * timeline-data.ts から復元したメディアの URL を、ワークスペースファイルの
 * 新鮮な署名付き URL で置き換える。
 */
function refreshMediaUrlsFromWorkspace(
  media: MediaItem[],
  workspaceFiles: Map<string, WorkspaceFile>,
): MediaItem[] {
  return media.map((m) => {
    if (!m.objectKey)
      return m;
    const subDir = m.type === "audio" ? "audio" : "media";
    const segments = m.objectKey.split("/");
    const fileName = segments[segments.length - 1] ?? m.id;
    const wsPath = `public/${subDir}/${fileName}`;
    const wsFile = workspaceFiles.get(wsPath);
    if (wsFile?.dataUrl) {
      return { ...m, url: wsFile.dataUrl };
    }
    return m;
  });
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

      const refreshedMedia = refreshMediaUrlsFromWorkspace(parsed.media, workspaceFiles);
      setMedia(refreshedMedia);
      setTimelineClips(mergedClips);
      resetCurrentTime();
      ensureStorageMediaEntries(refreshedMedia);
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
