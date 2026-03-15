"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { HydrationState } from "../state/workspace-store";

import { useEffect } from "react";
import { computeDataSignature, generateTimelineDataFile } from "../../preview/utils/timeline-data-codegen";
import { useWorkspaceStore } from "../state/workspace-store";
import { DEFAULT_TEMPLATE_FILES } from "../state/workspace-template";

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

/** Ensure Composition.tsx imports timeline-data. Migrate old templates if needed. */
function ensureCompositionImportsData(store: ReturnType<typeof useWorkspaceStore.getState>): void {
  const compositionFile = store.files.get(COMPOSITION_PATH);
  if (!compositionFile?.content)
    return;

  // Already imports timeline-data → no migration needed
  if (compositionFile.content.includes("timeline-data"))
    return;

  // Replace with the template version that imports timeline-data
  const templateComposition = DEFAULT_TEMPLATE_FILES.find(f => f.path === COMPOSITION_PATH);
  if (templateComposition) {
    store.updateFile(COMPOSITION_PATH, templateComposition.content);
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

    // Write timeline data
    const content = generateTimelineDataFile(clips, tracks, media, fps);
    if (store.files.has(DATA_PATH)) {
      store.updateFile(DATA_PATH, content);
    }
    else {
      store.createFile(DATA_PATH, content);
    }

    // Migrate Composition.tsx if it doesn't import timeline-data yet
    ensureCompositionImportsData(store);
  }, [clips, tracks, media, fps, lastAppliedSignatureRef, hydrationState]);
}
