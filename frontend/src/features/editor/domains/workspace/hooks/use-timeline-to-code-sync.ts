"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { HydrationState } from "../state/workspace-store";

import { useEffect } from "react";
import {
  clipFilePath,
  computeDataSignature,
  generateClipFile,
  generateCompositionFile,
  generateTimelineDataFile,
  patchClipPropsBlock,
} from "../../preview/utils/timeline-data-codegen";
import { useWorkspaceStore } from "../state/workspace-store";

const DATA_PATH = "src/timeline-data.ts";
const COMPOSITION_PATH = "src/Composition.tsx";
const CLIPS_DIR_PREFIX = "src/clips/";

type SyncTimelineToCodeParams = {
  clips: TimelineClip[]
  tracks: Track[]
  media: MediaItem[]
  fps: number
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
};

type UseTimelineToCodeSyncParams = SyncTimelineToCodeParams & {
  hydrationState: HydrationState
  enabled: boolean
};

function writeFileOrCreate(
  store: ReturnType<typeof useWorkspaceStore.getState>,
  path: string,
  content: string,
): void {
  if (store.files.has(path)) {
    store.updateFile(path, content);
  }
  else {
    store.createFile(path, content);
  }
}

/**
 * timeline state → workspace ファイルへの同期（命令的呼び出し用）。
 * エクスポート前やコードエディタの明示的更新で使用する。
 */
export function syncTimelineToCode({
  clips,
  tracks,
  media,
  fps,
  lastAppliedSignatureRef,
}: SyncTimelineToCodeParams): void {
  if (clips.length === 0)
    return;

  const store = useWorkspaceStore.getState();
  const mediaMap = new Map(media.map(m => [m.id, m]));

  const baseSignature = computeDataSignature(media, clips);
  const newClipContents = clips.map(clip => generateClipFile(clip, mediaMap.get(clip.mediaId)));
  const fullSignature = baseSignature + newClipContents.join("|");

  if (lastAppliedSignatureRef.current === fullSignature)
    return;

  writeFileOrCreate(store, DATA_PATH, generateTimelineDataFile(clips, tracks, media, fps));

  const activeClipPaths = new Set<string>();
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const content = newClipContents[i];
    if (!clip || content === undefined)
      continue;
    const path = clipFilePath(clip.id);
    activeClipPaths.add(path);
    const existing = store.files.get(path);
    if (!existing) {
      // 新規クリップ: テンプレートまるごと作成
      store.createFile(path, content);
      continue;
    }
    if (existing.content === content) {
      continue;
    }
    // 既存ファイルはレンダラ本体 (LLM やコードエディタが入れたカスタム部分) を
    // 保持し、CLIP_PROPS ブロックだけテンプレート最新値に差し替える。
    // マーカが片側でも欠けている場合は patch 不能 → 既存内容をそのまま残す
    // (フルカスタムファイルとみなして上書きしない)。
    const patched = patchClipPropsBlock(existing.content, content);
    if (patched !== null && patched !== existing.content) {
      store.updateFile(path, patched);
    }
  }

  for (const [path] of store.files) {
    if (path.startsWith(CLIPS_DIR_PREFIX) && !activeClipPaths.has(path)) {
      store.deleteFile(path);
    }
  }

  writeFileOrCreate(store, COMPOSITION_PATH, generateCompositionFile(clips, media));

  lastAppliedSignatureRef.current = fullSignature;
}

export function useTimelineToCodeSync({
  clips,
  tracks,
  media,
  fps,
  lastAppliedSignatureRef,
  hydrationState,
  enabled,
}: UseTimelineToCodeSyncParams): void {
  useEffect(() => {
    if (!enabled)
      return;
    if (hydrationState !== "ready")
      return;

    syncTimelineToCode({ clips, tracks, media, fps, lastAppliedSignatureRef });
  }, [clips, tracks, media, fps, lastAppliedSignatureRef, hydrationState, enabled]);
}
