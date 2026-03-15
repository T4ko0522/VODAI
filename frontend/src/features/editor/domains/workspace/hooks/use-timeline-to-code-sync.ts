"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { HydrationState } from "../state/workspace-store";

import { useEffect } from "react";
import { computeDataSignature, generateTimelineDataFile } from "../../preview/utils/timeline-data-codegen";
import { useWorkspaceStore } from "../state/workspace-store";

const DATA_PATH = "src/timeline-data.ts";

type UseTimelineToCodeSyncParams = {
  clips: TimelineClip[]
  tracks: Track[]
  media: MediaItem[]
  fps: number
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
  hydrationState: HydrationState
};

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
    const content = generateTimelineDataFile(clips, tracks, media, fps);
    if (store.files.has(DATA_PATH)) {
      store.updateFile(DATA_PATH, content);
    }
    else {
      store.createFile(DATA_PATH, content);
    }
  }, [clips, tracks, media, fps, lastAppliedSignatureRef, hydrationState]);
}
