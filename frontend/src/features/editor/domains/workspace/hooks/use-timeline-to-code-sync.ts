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
} from "../../preview/utils/timeline-data-codegen";
import { useWorkspaceStore } from "../state/workspace-store";

const DATA_PATH = "src/timeline-data.ts";
const COMPOSITION_PATH = "src/Composition.tsx";
const CLIPS_DIR_PREFIX = "src/clips/";

type UseTimelineToCodeSyncParams = {
  clips: TimelineClip[]
  tracks: Track[]
  media: MediaItem[]
  fps: number
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
  hydrationState: HydrationState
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

export function useTimelineToCodeSync({
  clips,
  tracks,
  media,
  fps,
  lastAppliedSignatureRef,
  hydrationState,
}: UseTimelineToCodeSyncParams): void {
  useEffect(() => {
    if (hydrationState !== "ready")
      return;
    if (clips.length === 0)
      return;

    const baseSignature = computeDataSignature(media, clips);

    const store = useWorkspaceStore.getState();
    const mediaMap = new Map(media.map(m => [m.id, m]));

    // per-clip ファイルの内容を含む完全署名を計算（reverse sync と同じフォーマット）
    const clipFileSignatures = clips.map((clip) => {
      const f = store.files.get(clipFilePath(clip.id));
      return f?.content ?? "";
    }).join("|");
    const fullSignature = baseSignature + clipFileSignatures;

    if (lastAppliedSignatureRef.current === fullSignature)
      return;

    // ① timeline-data.ts（メディアURL・タイミング等の構造データ）
    writeFileOrCreate(store, DATA_PATH, generateTimelineDataFile(clips, tracks, media, fps));

    // ② per-clip ファイル生成・更新
    const activeClipPaths = new Set<string>();
    const newClipContents: string[] = [];
    for (const clip of clips) {
      const path = clipFilePath(clip.id);
      activeClipPaths.add(path);
      const content = generateClipFile(clip, mediaMap.get(clip.mediaId));
      newClipContents.push(content);
      const existing = store.files.get(path);
      if (!existing) {
        store.createFile(path, content);
      }
      else if (existing.content !== content) {
        store.updateFile(path, content);
      }
    }

    // ③ 削除されたクリップのファイルを除去
    for (const [path] of store.files) {
      if (path.startsWith(CLIPS_DIR_PREFIX) && !activeClipPaths.has(path)) {
        store.deleteFile(path);
      }
    }

    // ④ Composition.tsx（per-clip import 方式）
    writeFileOrCreate(store, COMPOSITION_PATH, generateCompositionFile(clips, media));

    // ⑤ 書き込み後の実際のファイル内容で署名を更新（reverse sync とフォーマットを一致させる）
    lastAppliedSignatureRef.current = baseSignature + newClipContents.join("|");
  }, [clips, tracks, media, fps, lastAppliedSignatureRef, hydrationState]);
}
