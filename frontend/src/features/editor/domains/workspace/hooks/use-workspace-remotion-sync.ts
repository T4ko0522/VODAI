"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { WorkspaceFile } from "../state/workspace-store";

import { useEffect } from "react";
import { computeTimelineSignature, parseRemotionCodeToTimeline } from "../../preview/utils/remotion-timeline-parser";
import { computeDataSignature, parseTimelineDataFile } from "../../preview/utils/timeline-data-codegen";

const DATA_PATH = "src/timeline-data.ts";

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
        setMedia(parsed.media);
        setTracks(parsed.tracks);
        setTimelineClips(parsed.clips);
        resetCurrentTime();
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
