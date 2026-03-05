"use client";

import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { WorkspaceFile } from "../state/workspace-store";

import { useEffect, useRef } from "react";
import { parseRemotionCodeToTimeline } from "../../preview/utils/remotion-timeline-parser";

type UseWorkspaceRemotionSyncParams = {
  activeFilePath: string | null
  workspaceFiles: Map<string, WorkspaceFile>
  fps: number
  setMedia: React.Dispatch<React.SetStateAction<MediaItem[]>>
  setTracks: React.Dispatch<React.SetStateAction<Track[]>>
  setTimelineClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  resetCurrentTime: () => void
};

export function useWorkspaceRemotionSync({
  activeFilePath,
  workspaceFiles,
  fps,
  setMedia,
  setTracks,
  setTimelineClips,
  resetCurrentTime,
}: UseWorkspaceRemotionSyncParams): void {
  const lastAppliedRemotionSignatureRef = useRef<string | null>(null);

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

      const signature = JSON.stringify({
        file: path,
        media: parsed.media.map(m => `${m.type}:${m.url}:${m.duration}`),
        clips: parsed.clips.map(c => `${c.trackId}:${c.start}:${c.duration}:${c.offset}:${c.mediaId}`),
      });

      if (lastAppliedRemotionSignatureRef.current === signature) {
        return;
      }

      lastAppliedRemotionSignatureRef.current = signature;
      setMedia(parsed.media);
      setTracks(parsed.tracks);
      setTimelineClips(parsed.clips);
      resetCurrentTime();
      return;
    }
  }, [activeFilePath, fps, resetCurrentTime, setMedia, setTimelineClips, setTracks, workspaceFiles]);
}
