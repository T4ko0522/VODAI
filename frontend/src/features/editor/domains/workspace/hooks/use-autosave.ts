"use client";

import type * as React from "react";
import type { Marker, MediaItem, TimelineClip, Track } from "../../../types";
import { useEffect, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import {
  flushNow,
  startAutosave,
  stopAutosave,
} from "../state/autosave-scheduler";
import { useWorkspaceStore } from "../state/workspace-store";
import { syncTimelineToCode } from "./use-timeline-to-code-sync";

type UseAutosaveParams = {
  clips: TimelineClip[]
  tracks: Track[]
  media: MediaItem[]
  markers: Marker[]
  fps: number
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
};

/**
 * エディタにマウントしてフェーズ 1 の自動保存スケジューラを起動するフック。
 *
 * - 編集発生 → 1.5s debounce → saveWorkspaceToServer。
 * - メディアアップロード中は保存を抑止する。
 * - 保存リクエスト直前に timeline → code 同期を行う (プレビュータブ編集時の取り漏れ防止)。
 * - リトライ上限到達時に sonner トーストで通知する。
 * - 未保存のままページを離脱しようとした場合に beforeunload 警告を出す。
 */
export function useAutosave({
  clips,
  tracks,
  media,
  markers,
  fps,
  lastAppliedSignatureRef,
}: UseAutosaveParams): void {
  const depsRef = useRef({ clips, tracks, media, markers, fps, lastAppliedSignatureRef });
  useLayoutEffect(() => {
    depsRef.current = { clips, tracks, media, markers, fps, lastAppliedSignatureRef };
  });

  useEffect(() => {
    startAutosave({
      beforeFlush: () => {
        const d = depsRef.current;
        syncTimelineToCode({
          clips: d.clips,
          tracks: d.tracks,
          media: d.media,
          markers: d.markers,
          fps: d.fps,
          lastAppliedSignatureRef: d.lastAppliedSignatureRef,
        });
      },
      isMediaUploading: () => depsRef.current.media.some(m => m.status === "uploading"),
      onGiveUp: (message) => {
        toast.error("自動保存に失敗しました", {
          id: "autosave-giveup",
          description: `${message}（編集内容はこの画面を開いている間は保持されます）`,
          duration: Infinity,
          action: {
            label: "再試行",
            onClick: () => {
              void flushNow({ trigger: "retry" });
            },
          },
        });
      },
      onRecover: () => {
        toast.dismiss("autosave-giveup");
        toast.success("自動保存が復旧しました", { id: "autosave-recovered" });
      },
      onClearGiveUp: () => {
        toast.dismiss("autosave-giveup");
      },
    });
    return () => {
      stopAutosave();
    };
  }, []);

  // beforeunload 警告。saveWorkspaceToServer は MinIO への複数アップロードを伴うため
  // sendBeacon は採用しない (整合性リスクのほうが大きい)。
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent): void => {
      const state = useWorkspaceStore.getState();
      const dirty
        = state.remoteSaveState === "dirty"
          || state.remoteSaveState === "saving"
          || state.remoteSaveState === "error"
          || state.remoteSaveState === "conflict";
      if (!dirty)
        return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => {
      window.removeEventListener("beforeunload", handler);
    };
  }, []);
}
