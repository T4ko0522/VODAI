"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { HydrationState } from "../state/workspace-store";

import { useEffect } from "react";
import { computeTimelineSignature, parseRemotionCodeToTimeline } from "../../preview/utils/remotion-timeline-parser";
import { generateRemotionCode } from "../../preview/utils/timeline-to-remotion-codegen";
import { useWorkspaceStore } from "../state/workspace-store";

const COMPOSITION_PATH = "src/Composition.tsx";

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

    const code = generateRemotionCode(clips, tracks, media, fps);
    const parsed = parseRemotionCodeToTimeline(code, fps);
    if (!parsed)
      return;

    const signature = computeTimelineSignature(COMPOSITION_PATH, parsed.media, parsed.clips);

    if (lastAppliedSignatureRef.current === signature)
      return;

    lastAppliedSignatureRef.current = signature;

    const store = useWorkspaceStore.getState();
    if (store.files.has(COMPOSITION_PATH)) {
      store.updateFile(COMPOSITION_PATH, code);
    }
    else {
      store.createFile(COMPOSITION_PATH, code);
    }
  }, [clips, tracks, media, fps, lastAppliedSignatureRef, hydrationState]);
}
