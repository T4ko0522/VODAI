"use client";

import type * as React from "react";
import type { Marker, MediaItem, TimelineClip, Track } from "../../../types";
import type { HydrationState } from "../state/workspace-store";

import { useEffect } from "react";
import {
  clipFilePath,
  computeDataSignature,
  computeTimelineWriteSignature,
  generateClipFile,
  generateCompositionFile,
  generateTimelineDataFile,
  migrateLegacyClipFile,
  patchClipPropsBlock,
} from "../../preview/utils/timeline-data-codegen";
import { useWorkspaceStore } from "../state/workspace-store";

const DATA_PATH = "src/timeline-data.ts";
const COMPOSITION_PATH = "src/Composition.tsx";
const CLIPS_DIR_PREFIX = "src/clips/";

type SyncTimelineToCodeParams = {
  clips: TimelineClip[]
  tracks: Track[]
  media: MediaItem[]
  markers: Marker[]
  fps: number
  lastAppliedSignatureRef: React.MutableRefObject<string | null>
  /**
   * clips が空でも同期 (= 空 timeline-data / Composition の書き込み + clips/* の
   * 全削除) を許可するか。「初期化中の一時的な空」で全クリップファイルを消して
   * しまわないよう、呼び出し元が「ユーザー操作の結果として空になった」と保証
   * できる場合のみ true を渡す。デフォルト false (= 従来どおり空は早期リターン)。
   */
  allowEmpty?: boolean
};

type UseTimelineToCodeSyncParams = Omit<SyncTimelineToCodeParams, "allowEmpty"> & {
  hydrationState: HydrationState
  enabled: boolean
  /**
   * このフック自身が「非空の clips を一度でも観測したか」を追跡する専用 ref。
   * editor.tsx で保持し、プロジェクト切替時に false へリセットされる。
   *
   * 初期化判定に lastAppliedSignatureRef (useWorkspaceRemotionSync と共有) を
   * 使ってはならない: 兄弟 effect (useWorkspaceRemotionSync) と同一フラッシュ内で
   * 走るため、hydration 直後は共有 ref が先に非 null 化される一方、こちらの
   * クロージャの clips はまだ更新前の空のままとなり、「初期化済みの空」と
   * 誤判定して全クリップファイルを削除するレースになる。この ref は本フックの
   * effect 内でのみ true 化されるため、そのレースの影響を受けない。
   */
  hasSyncedNonEmptyRef: React.MutableRefObject<boolean>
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

/**
 * timeline state → workspace ファイルへの同期（命令的呼び出し用）。
 * エクスポート前やコードエディタの明示的更新で使用する。
 */
export function syncTimelineToCode({
  clips,
  tracks,
  media,
  markers,
  fps,
  lastAppliedSignatureRef,
  allowEmpty = false,
}: SyncTimelineToCodeParams): void {
  if (clips.length === 0 && !allowEmpty)
    return;

  const store = useWorkspaceStore.getState();
  const mediaMap = new Map(media.map(m => [m.id, m]));

  // signature の clip 部分は applyWorkspaceToTimeline と揃えるため、
  // "テンプレ再生成結果" ではなく "ストア実体" を使う。テンプレ再生成は
  // patchClipPropsBlock 後の実体と必ずしも一致しないため、両者で揃わないと
  // useWorkspaceRemotionSync と useTimelineToCodeSync が互いを発火し続ける。
  // track mute はクリップファイルへベイクせず、timeline-data.ts (tracks) と
  // 生成 Composition の volumeScale で表現する (timeline-data-codegen.ts 参照)。
  const newClipContents = clips.map(clip =>
    generateClipFile(clip, mediaMap.get(clip.mediaId)),
  );

  const computeStoreClipSignature = (): string => {
    const currentFiles = useWorkspaceStore.getState().files;
    return clips.map((clip) => {
      const f = currentFiles.get(clipFilePath(clip.id));
      return f?.content ?? "";
    }).join("|");
  };

  const nextTimelineData = generateTimelineDataFile(clips, tracks, media, fps, markers);
  const nextComposition = generateCompositionFile(clips, media);
  const currentClipSignature = computeStoreClipSignature();
  const readSignature = computeDataSignature(media, clips) + currentClipSignature;
  const writeSignature = computeTimelineWriteSignature(media, clips, tracks, markers) + currentClipSignature;
  const structuredFilesAreCurrent
    = store.files.get(DATA_PATH)?.content === nextTimelineData
      && store.files.get(COMPOSITION_PATH)?.content === nextComposition;
  if (
    lastAppliedSignatureRef.current === writeSignature
    || (lastAppliedSignatureRef.current === readSignature && structuredFilesAreCurrent)
  ) {
    return;
  }

  writeFileOrCreate(store, DATA_PATH, nextTimelineData);

  const activeClipPaths = new Set<string>();
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const content = newClipContents[i];
    if (!clip || content === undefined)
      continue;
    const path = clipFilePath(clip.id);
    activeClipPaths.add(path);
    const existing = store.files.get(path);
    if (!existing) {
      // 新規クリップ: テンプレートまるごと作成
      store.createFile(path, content);
      continue;
    }
    if (existing.content === content) {
      continue;
    }
    // volumeScale 導入前の既定テンプレートのまま (未カスタム) のファイルは
    // 最新テンプレートへ全体移行する。旧テンプレートは volumeScale prop を
    // 無視するため、移行しないと track mute がプレビュー / エクスポートに
    // 反映されない。カスタムありのファイルは対象外 (下の props パッチのみ)。
    const migrated = migrateLegacyClipFile(existing.content, content);
    if (migrated !== null) {
      store.updateFile(path, migrated);
      continue;
    }
    // 既存ファイルはレンダラ本体 (LLM やコードエディタが入れたカスタム部分) を
    // 保持し、CLIP_PROPS ブロックだけテンプレート最新値に差し替える。
    // マーカが片側でも欠けている場合は patch 不能 → 既存内容をそのまま残す
    // (フルカスタムファイルとみなして上書きしない)。
    const patched = patchClipPropsBlock(existing.content, content);
    if (patched !== null && patched !== existing.content) {
      store.updateFile(path, patched);
    }
  }

  for (const [path] of store.files) {
    if (path.startsWith(CLIPS_DIR_PREFIX) && !activeClipPaths.has(path)) {
      store.deleteFile(path);
    }
  }

  writeFileOrCreate(store, COMPOSITION_PATH, nextComposition);

  // 書き込み後の実体から再計算し、applyWorkspaceToTimeline 側と同じ
  // media/clips + clip file signature を保存する。markers/tracks は上の
  // 書き込み判定にのみ使い、workspace -> timeline の再 apply 判定には混ぜない。
  lastAppliedSignatureRef.current = computeDataSignature(media, clips) + computeStoreClipSignature();
}

export function useTimelineToCodeSync({
  clips,
  tracks,
  media,
  markers,
  fps,
  lastAppliedSignatureRef,
  hydrationState,
  enabled,
  hasSyncedNonEmptyRef,
}: UseTimelineToCodeSyncParams): void {
  useEffect(() => {
    if (!enabled)
      return;
    if (hydrationState !== "ready")
      return;

    if (clips.length > 0) {
      // 本フック自身のクロージャで非空を観測したときのみ true 化する
      // (hasSyncedNonEmptyRef の型コメント参照)。
      hasSyncedNonEmptyRef.current = true;
    }
    else if (!hasSyncedNonEmptyRef.current) {
      // 一度も非空を観測していない空は「初期化中」とみなして同期しない。
      // 観測後の空は「ユーザーが全クリップを削除した」状態なので allowEmpty で
      // 通常どおり同期し、自動保存の対象にする。
      return;
    }

    syncTimelineToCode({
      clips,
      tracks,
      media,
      markers,
      fps,
      lastAppliedSignatureRef,
      allowEmpty: hasSyncedNonEmptyRef.current,
    });
  }, [clips, tracks, media, markers, fps, lastAppliedSignatureRef, hydrationState, enabled, hasSyncedNonEmptyRef]);
}
