"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { WorkspaceFile } from "../state/workspace-store";

import { useEffect } from "react";
import { computeTimelineSignature, parseRemotionCodeToTimeline } from "../../preview/utils/remotion-timeline-parser";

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
  activeFilePath,
  workspaceFiles,
  fps,
  setMedia,
  setTracks,
  setTimelineClips,
  resetCurrentTime,
  lastAppliedSignatureRef,
}: UseWorkspaceRemotionSyncParams): void {
  useEffect(() => {
    const fileCandidates: string[] = [];
    if (activeFilePath) {
      fileCandidates.push(activeFilePath);
    }

    fileCandidates.push("src/Root.tsx");
    fileCandidates.push("src/Composition.tsx");
    fileCandidates.push("src/index.tsx");
    for (const path of workspaceFiles.keys()) {
      if (path.startsWith("src/") && (path.endsWith(".tsx") || path.endsWith(".jsx"))) {
        if (!fileCandidates.includes(path)) {
          fileCandidates.push(path);
        }
      }
    }

    for (const path of fileCandidates) {
      const file = workspaceFiles.get(path);
      if (!file?.content)
        continue;
      if (!file.content.includes("remotion"))
        continue;

      const parsed = parseRemotionCodeToTimeline(file.content, fps);
      if (!parsed)
        continue;

      const signature = computeTimelineSignature(path, parsed.media, parsed.clips);

      if (lastAppliedSignatureRef.current === signature) {
        return;
      }

      lastAppliedSignatureRef.current = signature;
      setMedia(parsed.media);
      setTracks(parsed.tracks);
      setTimelineClips(parsed.clips);
      resetCurrentTime();
      return;
    }
  }, [activeFilePath, fps, resetCurrentTime, setMedia, setTimelineClips, setTracks, workspaceFiles, lastAppliedSignatureRef]);
}
