"use client";

import type * as React from "react";
import type { Marker, MediaItem, TimelineClip, Track } from "../../../types";
import type { WorkspaceFile } from "../state/workspace-store";

import { useEffect } from "react";
import { decodeTextOverlay } from "../../../codecs/text-overlay-codec";
import { logEditorEvent, toErrorMessage } from "../../../shared/utils/editor-logger";
import { computeTimelineSignature, parseRemotionCodeToTimeline } from "../../preview/utils/remotion-timeline-parser";
import { resolveFileKey } from "../../preview/utils/resolve-media-urls";
import { clipFilePath, computeDataSignature, parseClipProps, parseTimelineDataFile } from "../../preview/utils/timeline-data-codegen";

const DATA_PATH = "src/timeline-data.ts";

// applyWorkspaceToTimeline の並行呼び出し対策の世代カウンタ。
// 署名 URL 解決の await 中に新しい apply が始まると、古い呼び出しの解決結果が
// 後から返ってきて最新 state を上書きする (stale write)。apply 開始時に自分の
// 世代を捕捉し、await 後に最新世代かを確認してから setState することで防ぐ。
// エディタはページにつき 1 インスタンスのためモジュールスコープで十分。
let applyGeneration = 0;

type ResolveSignedUrlsResult = {
  media: MediaItem[]
  /** 全 media の署名 URL 解決に成功したか。false のとき呼び出し元は signature を確定しない。 */
  ok: boolean
};

/**
 * 保存時 (timeline-data-codegen.ts の sanitizeMediaUrl) は objectKey がある media の
 * url に生の object_key 文字列を書き込む。hydration 直後はこの生 object_key のまま
 * <video>/<img> 等の描画層に渡さないよう、署名付き GET URL への一括解決を待ってから
 * 呼び出し元へ返す。
 *
 * - 解決対象が無ければ media をそのまま返す。
 * - 一括 API 呼び出しが失敗した場合、または個々の object_key の解決に失敗した場合は
 *   生の object_key を url に残さず、status: "error" を付けて返す（エラーはログに出す）。
 */
async function resolveSignedUrlsForMedia(media: MediaItem[]): Promise<ResolveSignedUrlsResult> {
  const fileKeyById = new Map<string, string>();
  for (const m of media) {
    const fileKey = resolveFileKey(m);
    if (fileKey)
      fileKeyById.set(m.id, fileKey);
  }
  if (fileKeyById.size === 0)
    return { media, ok: true };

  const markUnresolvedAsError = (): MediaItem[] =>
    media.map(m => (fileKeyById.has(m.id) ? { ...m, url: "", status: "error" } : m));

  try {
    const res = await fetch("/api/v1/storage/signed-urls", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ object_keys: Array.from(new Set(fileKeyById.values())) }),
    });
    if (!res.ok) {
      console.error(`[workspace-remotion-sync] signed-urls request failed: ${res.status} ${res.statusText}`);
      return { media: markUnresolvedAsError(), ok: false };
    }
    const json = await res.json() as { items: { object_key: string, url: string | null }[] };
    const urlByKey = new Map(json.items.map(i => [i.object_key, i.url]));
    let ok = true;
    const resolved = media.map((m) => {
      const fileKey = fileKeyById.get(m.id);
      if (!fileKey)
        return m;
      const url = urlByKey.get(fileKey);
      if (!url) {
        console.error(`[workspace-remotion-sync] signed url resolution failed for objectKey=${fileKey}`);
        ok = false;
        return { ...m, url: "", status: "error" as const };
      }
      // 解決成功: 過去の解決失敗で "error" のまま永続化されていた場合は "ready" に回復させる。
      return { ...m, url, status: m.status === "error" ? "ready" as const : m.status };
    });
    return { media: resolved, ok };
  }
  catch (error) {
    console.error("[workspace-remotion-sync] signed-urls request threw", error);
    return { media: markUnresolvedAsError(), ok: false };
  }
}

export type ApplyWorkspaceToTimelineParams = {
  workspaceFiles: Map<string, WorkspaceFile>
  fps: number
  setMedia: React.Dispatch<React.SetStateAction<MediaItem[]>>
  setTimelineClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  setMarkers?: React.Dispatch<React.SetStateAction<Marker[]>>
  setTracks?: React.Dispatch<React.SetStateAction<Track[]>>
  resetCurrentTime: () => void
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
};

/**
 * timeline-data.ts に保存された tracks (isMuted / isLocked / order) を
 * 現在の track state へ復元する。timeline の track は固定 ID (v1..v50) の
 * 汎用コンテナなので、保存側と同じ ID の track にのみマージする。
 *
 * - 保存された track: isMuted / isLocked / order を復元する
 * - 保存データに無い track: フルロードの意味論に合わせてフラグを外す
 *   (保存対象はクリップが載っている track のみのため、空 track の mute は
 *   保存されず、リロード後は初期状態へ戻るのが正)
 */
function restoreTracksFromSaved(prev: Track[], savedTracks: Track[]): Track[] {
  const savedById = new Map(savedTracks.map(t => [t.id, t]));
  return prev.map((track) => {
    const saved = savedById.get(track.id);
    const next: Track = { ...track };
    delete next.isMuted;
    delete next.isLocked;
    if (!saved)
      return next;
    if (typeof saved.order === "number")
      next.order = saved.order;
    if (saved.isMuted === true)
      next.isMuted = true;
    if (saved.isLocked === true)
      next.isLocked = true;
    return next;
  });
}

/**
 * workspace ファイルを parse して timeline state に反映する。
 * LLM チャット応答後やデバッグエディタの「反映」ボタンから呼ばれる。
 *
 * Priority 1 (timeline-data.ts) 経路は署名付き URL の解決を伴うため非同期。
 * 呼び出し元は fire-and-forget (`void applyWorkspaceToTimeline(...)`) で呼ぶこと。
 */
export async function applyWorkspaceToTimeline({
  workspaceFiles,
  fps,
  setMedia,
  setTimelineClips,
  setMarkers,
  setTracks,
  resetCurrentTime,
  lastAppliedSignatureRef,
}: ApplyWorkspaceToTimelineParams): Promise<void> {
  // 自分の世代を捕捉。以降に新しい apply が始まった場合、この呼び出しは stale となり
  // await 後の setState をスキップする。
  const generation = ++applyGeneration;

  // Priority 1: Parse structured timeline-data.ts (lossless)
  const dataFile = workspaceFiles.get(DATA_PATH);
  if (dataFile?.content) {
    const parsed = parseTimelineDataFile(dataFile.content);
    if (parsed && parsed.clips.length > 0) {
      const clipFileSignatures = parsed.clips.map((clip) => {
        const f = workspaceFiles.get(clipFilePath(clip.id));
        return f?.content ?? "";
      }).join("|");
      const signature = computeDataSignature(parsed.media, parsed.clips) + clipFileSignatures;
      if (lastAppliedSignatureRef.current === signature)
        return;

      const mergedClips = parsed.clips.map((clip) => {
        const clipFile = workspaceFiles.get(clipFilePath(clip.id));
        if (!clipFile?.content)
          return { ...clip, speed: 1 };
        const props = parseClipProps(clipFile.content);
        if (!props)
          return { ...clip, speed: 1 };

        const merged: TimelineClip = {
          ...clip,
          speed: typeof props.speed === "number" ? props.speed : 1,
          scale: typeof props.scale === "number" ? props.scale : undefined,
          volume: typeof props.volume === "number" ? props.volume : undefined,
          freezeAt: typeof props.freezeAt === "number" ? props.freezeAt : undefined,
        };

        const overlay = decodeTextOverlay(props);
        if (overlay) {
          merged.textOverlay = overlay;
        }
        return merged;
      });

      // 署名付き URL の解決を待ってから clips/media を同一 tick でまとめて set する。
      // setTimelineClips → (await) → setMedia のように分割すると、hydrationState は
      // 既にこの時点で "ready" のため、useTimelineToCodeSync が「新 clips + 旧 media」
      // という不整合な組み合わせで発火し、誤った timeline-data.ts の再書き込みを
      // 引き起こしてしまう。両方を同じ同期区間で set することでその中間状態を避ける。
      const { media: resolvedMedia, ok } = await resolveSignedUrlsForMedia(parsed.media);

      // await 中に新しい apply が始まっていたら stale。古い解決結果で上書きしない。
      if (generation !== applyGeneration)
        return;

      setTimelineClips(mergedClips);
      setMedia(resolvedMedia);
      setMarkers?.(parsed.markers);
      // tracks (isMuted / isLocked / order) も timeline へ復元する。
      // apply 側の signature に tracks を含めない非対称設計は維持する
      // (computeTimelineWriteSignature のコメント参照)。
      setTracks?.(prev => restoreTracksFromSaved(prev, parsed.tracks));
      resetCurrentTime();

      // signature の確定は適用成功後。解決に失敗した場合は確定しないことで、
      // 次の workspaceFiles 変化時に同じ signature でもバッチ再試行が自然に走る。
      if (ok) {
        lastAppliedSignatureRef.current = signature;
      }
      return;
    }

    if (parsed && parsed.clips.length === 0 && parsed.media.length > 0) {
      // 全クリップ削除が保存された timeline-data。クリップは無いが
      // メディアライブラリは復元する (このパスは ⑳ で空 timeline が
      // 永続化可能になったことで初めて到達する)。
      //
      // signature は非空パス (computeDataSignature + clipFileSignatures) と
      // 同じ形。clips=[] では clip 部分が空文字なので base のみとなり、
      // syncTimelineToCode が空同期時に保存する値と一致して相互発火しない。
      // 空状態で共有 ref を非 null 化しても、useTimelineToCodeSync の
      // 初期化判定は専用の hasSyncedNonEmptyRef に分離済みのため安全。
      const signature = computeDataSignature(parsed.media, []);
      if (lastAppliedSignatureRef.current === signature)
        return;

      // 非空パスと同じく署名付き URL の解決を待ってから set する
      // (生の objectKey が描画層へ渡って 404 になるのを防ぐ)。
      const { media: resolvedMedia, ok } = await resolveSignedUrlsForMedia(parsed.media);

      // await 中に新しい apply が始まっていたら stale。古い解決結果で上書きしない。
      if (generation !== applyGeneration)
        return;

      // setTimelineClips / resetCurrentTime は呼ばない: clips はマウント時点で
      // 空であり、編集途中の適用でユーザー操作を巻き戻さないため。
      setMedia(resolvedMedia);
      setMarkers?.(parsed.markers);

      // signature の確定は適用成功後。解決に失敗した場合は確定せず、
      // 次の workspaceFiles 変化時にバッチ再試行が走る (非空パスと同じ方針)。
      if (ok) {
        lastAppliedSignatureRef.current = signature;
      }
      // Priority 2 (JSX パース) は空 Composition から何も得られないためスキップ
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
    setTimelineClips(parsed.clips);
    resetCurrentTime();
    return;
  }
}

type UseWorkspaceRemotionSyncParams = {
  activeFilePath: string | null
  workspaceFiles: Map<string, WorkspaceFile>
  fps: number
  setMedia: React.Dispatch<React.SetStateAction<MediaItem[]>>
  setTimelineClips: React.Dispatch<React.SetStateAction<TimelineClip[]>>
  setMarkers?: React.Dispatch<React.SetStateAction<Marker[]>>
  setTracks?: React.Dispatch<React.SetStateAction<Track[]>>
  resetCurrentTime: () => void
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
};

/**
 * 初回 hydration 時に workspace → timeline 復元を行う hook。
 * 通常の編集中は自動同期せず、LLM チャットやデバッグエディタから明示的に
 * applyWorkspaceToTimeline() を呼ぶ。
 */
export function useWorkspaceRemotionSync({
  activeFilePath: _activeFilePath,
  workspaceFiles,
  fps,
  setMedia,
  setTimelineClips,
  setMarkers,
  setTracks,
  resetCurrentTime,
  lastAppliedSignatureRef,
}: UseWorkspaceRemotionSyncParams): void {
  useEffect(() => {
    void applyWorkspaceToTimeline({
      workspaceFiles,
      fps,
      setMedia,
      setTimelineClips,
      setMarkers,
      setTracks,
      resetCurrentTime,
      lastAppliedSignatureRef,
    }).catch((error: unknown) => {
      logEditorEvent("error", "editor.workspace.apply_to_timeline_failed", {
        projectId: null,
        trigger: "hydration",
        error: toErrorMessage(error),
      });
    });
  }, [fps, resetCurrentTime, setMedia, setTimelineClips, setMarkers, setTracks, workspaceFiles, lastAppliedSignatureRef]);
}
