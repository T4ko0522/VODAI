"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { HydrationState } from "../state/workspace-store";

import { useEffect } from "react";
import {
  computeDataSignature,
  generateCompositionFile,
  generateTimelineDataFile,
  getUsedClipTypes,
} from "../../preview/utils/timeline-data-codegen";
import { useWorkspaceStore } from "../state/workspace-store";
import { CLIP_COMPONENT_TEMPLATES } from "../state/workspace-template";

const DATA_PATH = "src/timeline-data.ts";
const COMPOSITION_PATH = "src/Composition.tsx";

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

    const signature = computeDataSignature(media, clips);

    if (lastAppliedSignatureRef.current === signature)
      return;

    lastAppliedSignatureRef.current = signature;

    const store = useWorkspaceStore.getState();

    // ① timeline-data.ts
    writeFileOrCreate(store, DATA_PATH, generateTimelineDataFile(clips, tracks, media, fps));

    // ② 使用中タイプ判定 → Composition.tsx 生成
    const usedTypes = getUsedClipTypes(clips, media);
    writeFileOrCreate(store, COMPOSITION_PATH, generateCompositionFile(usedTypes));

    // ③ コンポーネントファイル（存在しない場合は作成、古い場合は更新）
    for (const type of usedTypes) {
      const tmpl = CLIP_COMPONENT_TEMPLATES[type];
      const existing = store.files.get(tmpl.path);
      if (!existing) {
        store.createFile(tmpl.path, tmpl.content);
      }
      else if (existing.content !== tmpl.content) {
        store.updateFile(tmpl.path, tmpl.content);
      }
    }
  }, [clips, tracks, media, fps, lastAppliedSignatureRef, hydrationState]);
}
