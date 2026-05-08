"use client";

import type * as React from "react";
import type { Marker, TimelineClip } from "../../../types";
import type { ChatMessage } from "../../panels/components/editor-chat";
import type { SidebarView } from "../components/sidebar";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyChatCodeChanges,
  sendChatMessage,
  waitForCodegenResult,
} from "../../workspace/services/chat-api";
import { useWorkspaceStore } from "../../workspace/state/workspace-store";

const FAVORITES_STORAGE_PREFIX = "vodai-editor-favorites-";

function getFavoritesStorageKey(storageKey: string): string {
  return `${FAVORITES_STORAGE_PREFIX}${storageKey}`;
}

function loadFavoritesFromStorage(storageKey: string): string[] {
  try {
    const raw = typeof window !== "undefined"
      ? localStorage.getItem(getFavoritesStorageKey(storageKey))
      : null;
    if (raw == null)
      return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed))
      return [];
    return parsed.filter((id): id is string => typeof id === "string");
  }
  catch {
    return [];
  }
}

function saveFavoritesToStorage(storageKey: string, ids: string[]): void {
  try {
    if (typeof window === "undefined")
      return;
    localStorage.setItem(getFavoritesStorageKey(storageKey), JSON.stringify(ids));
  }
  catch {
    // quota or private mode
  }
}

type UseEditorUiStateParams = {
  onSeek: (time: number) => void
  /** プロジェクトごとのストレージキー（例: toEditorProjectId(projectId)）。お気に入りを localStorage に永続化するために使用 */
  storageKey: string
  /** チャットメッセージ送信時にタイムラインの現在状態を取得するコールバック */
  getTimelineClips: () => TimelineClip[]
  /** スナップショットからタイムライン状態を復元するコールバック */
  restoreTimelineClips: (clips: TimelineClip[]) => void
  /** LLM チャットが workspace を変更した後、timeline state に反映するコールバック */
  onApplyWorkspaceToTimeline: () => void
};

export type RightPanelTab = "chat" | "inspector";

type UseEditorUiStateResult = {
  activeView: SidebarView
  isPanelOpen: boolean
  setIsPanelOpen: React.Dispatch<React.SetStateAction<boolean>>
  rightPanelTab: RightPanelTab
  setRightPanelTab: React.Dispatch<React.SetStateAction<RightPanelTab>>
  playerZoom: number
  setPlayerZoom: React.Dispatch<React.SetStateAction<number>>
  isCinemaMode: boolean
  setIsCinemaMode: React.Dispatch<React.SetStateAction<boolean>>
  isShortcutsOpen: boolean
  setIsShortcutsOpen: React.Dispatch<React.SetStateAction<boolean>>
  isSafeGuidesVisible: boolean
  setIsSafeGuidesVisible: React.Dispatch<React.SetStateAction<boolean>>
  isLooping: boolean
  setIsLooping: React.Dispatch<React.SetStateAction<boolean>>
  selectedTextPresetId: string | null
  setSelectedTextPresetId: React.Dispatch<React.SetStateAction<string | null>>
  favoriteMediaIds: string[]
  toggleFavoriteMedia: (mediaId: string) => void
  chatMessages: ChatMessage[]
  isChatLoading: boolean
  markers: Marker[]
  showAddMarkerDialog: boolean
  setShowAddMarkerDialog: React.Dispatch<React.SetStateAction<boolean>>
  handleViewChange: (view: SidebarView) => void
  handleTogglePanel: () => void
  handleSendChatMessage: (content: string) => void
  handleRestoreSnapshot: (snapshot: TimelineClip[]) => void
  handleAddMarker: (marker: Omit<Marker, "id">) => void
  handleMarkerClick: (marker: Marker) => void
  handleMarkerDelete: (markerId: string) => void
  handleMarkerUpdate: (markerId: string, changes: Partial<Marker>) => void
};

export function useEditorUiState({ onSeek, storageKey, getTimelineClips, restoreTimelineClips, onApplyWorkspaceToTimeline }: UseEditorUiStateParams): UseEditorUiStateResult {
  const [activeView, setActiveView] = useState<SidebarView>("media");
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const [playerZoom, setPlayerZoom] = useState(1);
  const [isCinemaMode, setIsCinemaMode] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isSafeGuidesVisible, setIsSafeGuidesVisible] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [selectedTextPresetId, setSelectedTextPresetId] = useState<string | null>(null);
  const storageKeyRef = useRef(storageKey);
  const getTimelineClipsRef = useRef(getTimelineClips);
  getTimelineClipsRef.current = getTimelineClips;
  const restoreTimelineClipsRef = useRef(restoreTimelineClips);
  restoreTimelineClipsRef.current = restoreTimelineClips;
  const onApplyWorkspaceToTimelineRef = useRef(onApplyWorkspaceToTimeline);
  onApplyWorkspaceToTimelineRef.current = onApplyWorkspaceToTimeline;
  const [favoriteMediaIds, setFavoriteMediaIds] = useState<string[]>(() => loadFavoritesFromStorage(storageKey));
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>("chat");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [showAddMarkerDialog, setShowAddMarkerDialog] = useState(false);

  // codegen ジョブごとの AbortController。プロジェクト切替/unmount で
  // in-flight ポーリングを中断し、別プロジェクトの workspace に結果が
  // 適用されるのを防ぐ。
  const inFlightCodegenControllersRef = useRef<Map<string, AbortController>>(new Map());

  // storageKey 変化検知は commit 後の effect に置く。render 本体で
  // setState / abort を呼ぶと Strict Mode の二重 render で abort が
  // 重複発火し、まだ進行中の codegen ジョブを意図せず中断するリスクが
  // ある。ref ガードにより同じ key の再 render では何もしないため、
  // 初回 mount の StrictMode 二重実行でも追加 abort は発生しない。
  // setFavoriteMediaIds は localStorage 由来の derived state を
  // storageKey 変化に同期させる正規パターン（React 公式の「Adjusting
  // state when a prop changes」相当）なので、eslint ルールを抑止する。
  useEffect(() => {
    if (storageKeyRef.current === storageKey) {
      return;
    }
    for (const ctrl of inFlightCodegenControllersRef.current.values()) {
      ctrl.abort();
    }
    inFlightCodegenControllersRef.current.clear();
    storageKeyRef.current = storageKey;
    // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect
    setFavoriteMediaIds(loadFavoritesFromStorage(storageKey));
  }, [storageKey]);

  useEffect(() => {
    const controllers = inFlightCodegenControllersRef.current;
    return () => {
      for (const ctrl of controllers.values()) {
        ctrl.abort();
      }
      controllers.clear();
    };
  }, []);

  const toggleFavoriteMedia = useCallback((mediaId: string) => {
    setFavoriteMediaIds((prev) => {
      const next = prev.includes(mediaId) ? prev.filter(id => id !== mediaId) : [...prev, mediaId];
      saveFavoritesToStorage(storageKey, next);
      return next;
    });
  }, [storageKey]);

  const handleViewChange = useCallback((view: SidebarView) => {
    setActiveView(view);
    setIsPanelOpen(true);
  }, []);

  const handleTogglePanel = useCallback(() => {
    setIsPanelOpen(p => !p);
  }, []);

  const handleSendChatMessage = useCallback((content: string) => {
    const projectId = useWorkspaceStore.getState().projectId;
    if (!projectId)
      return;

    const snapshot = structuredClone(getTimelineClipsRef.current());

    setChatMessages(prev => [
      ...prev,
      { id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, role: "user", content, timelineSnapshot: snapshot },
    ]);
    setIsChatLoading(true);

    const files = useWorkspaceStore.getState().files;
    sendChatMessage(projectId, content, files)
      .then(async (response) => {
        // アシスタント応答を追加
        setChatMessages(prev => [
          ...prev,
          { id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, role: "assistant", content: response.content },
        ]);

        // code_request の場合、コード生成は非同期ジョブとして実行されているので
        // 完了をポーリングして待ち、結果を workspace に適用する。
        if (!response.codegen_job_id)
          return;

        const jobId = response.codegen_job_id;
        const controller = new AbortController();
        inFlightCodegenControllersRef.current.set(jobId, controller);

        try {
          const code = await waitForCodegenResult(jobId, { signal: controller.signal });

          // 適用直前にプロジェクト ID を再確認する。ポーリング中に
          // プロジェクトを切り替えていた場合、別プロジェクトの workspace
          // に結果が混入するのを防ぐ。
          if (useWorkspaceStore.getState().projectId !== projectId)
            return;

          const store = useWorkspaceStore.getState();
          const applied = applyChatCodeChanges(code, {
            createFile: store.createFile,
            updateFile: store.updateFile,
            deleteFile: store.deleteFile,
          });
          if (applied > 0) {
            // workspace の変更を timeline state に反映（プレビューに即座に反映される）
            onApplyWorkspaceToTimelineRef.current();
            setChatMessages(prev => [
              ...prev,
              {
                id: `system-${Date.now()}`,
                role: "assistant",
                content: `${applied}個のファイルを更新しました: ${code.explanation}`,
              },
            ]);
          }
        }
        finally {
          inFlightCodegenControllersRef.current.delete(jobId);
        }
      })
      .catch((error: unknown) => {
        // プロジェクト切替 / unmount による中断はユーザー向けエラーにしない。
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        const message = error instanceof Error ? error.message : "エラーが発生しました";
        setChatMessages(prev => [
          ...prev,
          { id: `error-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, role: "assistant", content: `エラー: ${message}` },
        ]);
      })
      .finally(() => {
        setIsChatLoading(false);
      });
  }, []);

  const handleRestoreSnapshot = useCallback((snapshot: TimelineClip[]) => {
    restoreTimelineClipsRef.current(structuredClone(snapshot));
  }, []);

  const handleAddMarker = useCallback((marker: Omit<Marker, "id">) => {
    const newMarker: Marker = {
      ...marker,
      id: `marker-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    };
    setMarkers(prev => [...prev, newMarker].sort((a, b) => a.time - b.time));
  }, []);

  const handleMarkerClick = useCallback((marker: Marker) => {
    onSeek(marker.time);
  }, [onSeek]);

  const handleMarkerDelete = useCallback((markerId: string) => {
    setMarkers(prev => prev.filter(m => m.id !== markerId));
  }, []);

  const handleMarkerUpdate = useCallback((markerId: string, changes: Partial<Marker>) => {
    setMarkers(prev =>
      prev.map(m => (m.id === markerId ? { ...m, ...changes } : m)).sort((a, b) => a.time - b.time),
    );
  }, []);

  return {
    activeView,
    isPanelOpen,
    setIsPanelOpen,
    rightPanelTab,
    setRightPanelTab,
    playerZoom,
    setPlayerZoom,
    isCinemaMode,
    setIsCinemaMode,
    isShortcutsOpen,
    setIsShortcutsOpen,
    isSafeGuidesVisible,
    setIsSafeGuidesVisible,
    isLooping,
    setIsLooping,
    selectedTextPresetId,
    setSelectedTextPresetId,
    favoriteMediaIds,
    toggleFavoriteMedia,
    chatMessages,
    isChatLoading,
    markers,
    showAddMarkerDialog,
    setShowAddMarkerDialog,
    handleViewChange,
    handleTogglePanel,
    handleSendChatMessage,
    handleRestoreSnapshot,
    handleAddMarker,
    handleMarkerClick,
    handleMarkerDelete,
    handleMarkerUpdate,
  };
}
