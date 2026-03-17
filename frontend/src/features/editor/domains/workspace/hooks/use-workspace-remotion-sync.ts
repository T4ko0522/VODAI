"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { WorkspaceFile } from "../state/workspace-store";

import { useEffect } from "react";
import { computeTimelineSignature, parseRemotionCodeToTimeline } from "../../preview/utils/remotion-timeline-parser";
import { computeDataSignature, parseTimelineDataFile } from "../../preview/utils/timeline-data-codegen";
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
      store.createBinaryFile(wsPath, m.url, MIME_MAP[m.type] ?? "application/octet-stream");
      // storageObjectKey を設定（再保存時に再アップロード回避）
      const current = store.files.get(wsPath);
      if (current) {
        store.files.set(wsPath, { ...current, storageObjectKey: m.objectKey });
      }
    }
  }
}

/**
 * timeline-data.ts から復元したメディアの URL を、ワークスペースファイルの
 * 新鮮な署名付き URL で置き換える。timeline-data.ts 内の URL は保存時のものなので
 * 期限切れの可能性がある。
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

type UseWorkspaceRemotionSyncParams = {
  activeFilePath: string | null
  workspaceFiles: Map<string, WorkspaceFile>
  fps: number
  setMedia: React.Dispatch<React.SetStateAction<MediaItem[]>>
  setTracks: React.Dispatch<React.SetStateAction<Track[]>>
  setTimelineClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  resetCurrentTime: () => void
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
};

export function useWorkspaceRemotionSync({
  activeFilePath: _activeFilePath,
  workspaceFiles,
  fps,
  setMedia,
  setTracks,
  setTimelineClips,
  resetCurrentTime,
  lastAppliedSignatureRef,
}: UseWorkspaceRemotionSyncParams): void {
  useEffect(() => {
    // Priority 1: Parse structured timeline-data.ts (lossless)
    const dataFile = workspaceFiles.get(DATA_PATH);
    if (dataFile?.content) {
      const parsed = parseTimelineDataFile(dataFile.content);
      if (parsed && parsed.clips.length > 0) {
        const signature = computeDataSignature(parsed.media, parsed.clips);
        if (lastAppliedSignatureRef.current === signature)
          return;

        lastAppliedSignatureRef.current = signature;

        // ワークスペースファイルの新鮮な署名付き URL でメディア URL を更新
        const refreshedMedia = refreshMediaUrlsFromWorkspace(parsed.media, workspaceFiles);
        setMedia(refreshedMedia);
        setTracks(parsed.tracks);
        setTimelineClips(parsed.clips);
        resetCurrentTime();

        // objectKey を持つメディアのワークスペースバイナリエントリを再構築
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
      setTracks(parsed.tracks);
      setTimelineClips(parsed.clips);
      resetCurrentTime();
      return;
    }
  }, [fps, resetCurrentTime, setMedia, setTimelineClips, setTracks, workspaceFiles, lastAppliedSignatureRef]);
}
