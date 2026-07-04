"use client";

import type * as React from "react";
import type { Marker, TimelineClip } from "../../../types";
import type { ChatMessage, ChatProposal, ChatRestoreSnapshot } from "../../panels/components/editor-chat";
import type { SidebarView } from "../components/sidebar";
import type { ChatCodeResponse } from "@/app/api/v1/chat/messages/schema";

import { useCallback, useEffect, useRef, useState } from "react";
import { logEditorEvent } from "../../../shared/utils/editor-logger";
import { isScratchProjectId } from "../../project/utils/project-id";
import {
  applyChatCodeChanges,
  createConversation,
  listConversationMessages,
  listConversations,
  sendChatMessage,
  streamChatMessage,
} from "../../workspace/services/chat-api";
import { computeLineDiff } from "../../workspace/services/line-diff";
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

function countContentLines(content: string): number {
  return content === "" ? 0 : content.split("\n").length;
}

function buildChatProposal(code: ChatCodeResponse, currentFiles: ReturnType<typeof useWorkspaceStore.getState>["files"]): ChatProposal {
  return {
    explanation: code.explanation,
    status: "pending",
    files: code.files.map((file) => {
      if (file.action === "create") {
        return {
          ...file,
          addedLines: countContentLines(file.content),
          removedLines: 0,
        };
      }

      const currentContent = currentFiles.get(file.path)?.content ?? "";
      if (file.action === "delete") {
        return {
          ...file,
          addedLines: 0,
          removedLines: countContentLines(currentContent),
        };
      }

      const diff = computeLineDiff(currentContent, file.content);
      return {
        ...file,
        addedLines: diff.filter(entry => entry.type === "added" || entry.type === "modified").length,
        removedLines: diff.filter(entry => entry.type === "deleted" || entry.type === "modified").length,
      };
    }),
  };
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
  setMarkers: React.Dispatch<React.SetStateAction<Marker[]>>
  showAddMarkerDialog: boolean
  setShowAddMarkerDialog: React.Dispatch<React.SetStateAction<boolean>>
  handleViewChange: (view: SidebarView) => void
  handleTogglePanel: () => void
  handleSendChatMessage: (content: string) => void
  handleAcceptProposal: (messageId: string) => void
  handleRejectProposal: (messageId: string) => void
  handleRestoreSnapshot: (snapshot: ChatRestoreSnapshot) => void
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
  const chatMessagesRef = useRef<ChatMessage[]>([]);
  chatMessagesRef.current = chatMessages;
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [showAddMarkerDialog, setShowAddMarkerDialog] = useState(false);

  // プロジェクトごとにキャッシュする会話ID。
  // チャット初回送信時に POST /api/v1/conversations で作成し、以降は再利用する。
  // storageKey 変化（プロジェクト切替）時にリセットする。
  const conversationIdRef = useRef<string | null>(null);
  // 同時に複数の送信が走った場合に会話を二重作成しないためのインフライトガード。
  // 作成中は Promise を保持し、完了まで待機させる。
  const pendingConversationRef = useRef<Promise<string> | null>(null);
  // 履歴復元とユーザー送信が競合した場合は、先に始まった復元を破棄する。
  // storageKey 切替や unmount 時も世代を進め、古い project の履歴適用を防ぐ。
  const restoreGenerationRef = useRef(0);

  // codegen ジョブごとの中断ハンドル。プロジェクト切替/unmount で
  // in-flight な SSE / ポーリングを中断し、別プロジェクトの workspace に
  // 結果が適用されるのを防ぐ。AbortController も streamChatMessage の
  // StreamHandle も `{ abort: () => void }` の shape で入る。
  const inFlightCodegenControllersRef = useRef<Map<string, { abort: () => void }>>(new Map());
  const proposalProjectIdsRef = useRef<Map<string, string>>(new Map());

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
    const hadInFlightChat = inFlightCodegenControllersRef.current.size > 0;
    for (const ctrl of inFlightCodegenControllersRef.current.values()) {
      ctrl.abort();
    }
    inFlightCodegenControllersRef.current.clear();
    if (hadInFlightChat) {
      // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect
      setIsChatLoading(false);
    }
    // プロジェクト切替時は会話IDをリセットして次回送信時に再作成させる
    restoreGenerationRef.current++;
    conversationIdRef.current = null;
    pendingConversationRef.current = null;
    // 旧プロジェクトの提案 messageId→projectId 対応は不要になるため破棄する
    // （単調増加を防ぐ）。切替ガード自体は projectId 照合で成立しているため、
    // ここで clear しても切替前提案の無効化ログには影響しない。
    proposalProjectIdsRef.current.clear();
    storageKeyRef.current = storageKey;
    // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect
    setFavoriteMediaIds(loadFavoritesFromStorage(storageKey));
    // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect
    setMarkers([]);
    // 旧プロジェクトのチャットを残さない。ref も同期させておかないと、
    // 直後に走る履歴復元 effect の `chatMessagesRef.current.length > 0`
    // ガードが旧メッセージで真になり、新プロジェクトの履歴復元がスキップ
    // されてしまう（in-place ルーティングで Editor が再マウントされない
    // ケースの対策）。
    chatMessagesRef.current = [];
    // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect
    setChatMessages([]);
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

  useEffect(() => {
    const projectId = useWorkspaceStore.getState().projectId;
    if (!projectId || isScratchProjectId(projectId) || projectId !== storageKey) {
      return;
    }

    const generation = ++restoreGenerationRef.current;
    let isCancelled = false;

    // eslint-disable-next-line react-hooks-extra/no-direct-set-state-in-use-effect
    setIsChatLoading(true);

    listConversations(projectId)
      .then(async (conversations) => {
        const latest = conversations[0];
        if (!latest) {
          return null;
        }
        const messages = await listConversationMessages(latest.id);
        return { conversationId: latest.id, messages };
      })
      .then((history) => {
        if (
          isCancelled
          || restoreGenerationRef.current !== generation
          || !history
          || chatMessagesRef.current.length > 0
          || pendingConversationRef.current !== null
          || conversationIdRef.current !== null
        ) {
          return;
        }

        conversationIdRef.current = history.conversationId;
        const restoredMessages: ChatMessage[] = history.messages
          .filter(message => message.status === "completed")
          .filter((message): message is typeof message & { role: "user" | "assistant" } =>
            message.role === "user" || message.role === "assistant")
          .map(message => ({
            id: message.id,
            role: message.role,
            content: message.content ?? "",
          }));

        if (restoredMessages.length > 0) {
          setChatMessages(restoredMessages);
        }
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "チャット履歴の復元に失敗しました";
        logEditorEvent("warn", "editor.chat.restore", {
          projectId,
          error: message,
        });
      })
      .finally(() => {
        if (
          isCancelled
          || restoreGenerationRef.current !== generation
          || chatMessagesRef.current.length > 0
          || pendingConversationRef.current !== null
          || inFlightCodegenControllersRef.current.size > 0
        ) {
          return;
        }
        setIsChatLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [storageKey]);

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

  // プロジェクトに紐づく会話IDを取得する（未作成なら作成して返す）。
  // 同時呼び出しがあっても pendingConversationRef により1回のみ作成される。
  const getOrCreateConversationId = useCallback((projectId: string): Promise<string> => {
    if (conversationIdRef.current !== null) {
      return Promise.resolve(conversationIdRef.current);
    }
    if (pendingConversationRef.current !== null) {
      return pendingConversationRef.current;
    }
    const pending = createConversation(projectId).then((id) => {
      conversationIdRef.current = id;
      pendingConversationRef.current = null;
      return id;
    }).catch((err: unknown) => {
      pendingConversationRef.current = null;
      throw err;
    });
    pendingConversationRef.current = pending;
    return pending;
  }, []);

  const handleSendChatMessage = useCallback((content: string) => {
    const projectId = useWorkspaceStore.getState().projectId;
    if (!projectId)
      return;

    restoreGenerationRef.current++;
    const timelineSnapshot = structuredClone(getTimelineClipsRef.current());
    const workspaceSnapshot = useWorkspaceStore.getState().snapshotFiles();

    setChatMessages(prev => [
      ...prev,
      { id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, role: "user", content, timelineSnapshot, workspaceSnapshot },
    ]);
    setIsChatLoading(true);

    const files = useWorkspaceStore.getState().files;
    getOrCreateConversationId(projectId)
      .then(conversationId => sendChatMessage(projectId, conversationId, content, files))
      .then((response) => {
        // 非同期スキーマ移行後、アシスタント本文は assistant_message_id への
        // SSE ストリーミングで配信される。`done` / `failed` を受信した時点で
        // 表示を確定させる。code_request 経路では codegen_done 受信時に
        // streamChatMessage が内部で fetchCodegenResult を 1 回呼んで code を返す。
        const { assistant_message_id: assistantMessageId, job_id: jobId } = response;
        const finishChatRequest = () => {
          inFlightCodegenControllersRef.current.delete(jobId);
          setIsChatLoading(false);
        };

        const handle = streamChatMessage(
          assistantMessageId,
          {
            onCode: (code) => {
              try {
                // 提案作成直前にプロジェクト ID を再確認する。受信中に
                // プロジェクトを切り替えていた場合、別プロジェクトの workspace
                // に紐づく提案が混入するのを防ぐ。
                if (useWorkspaceStore.getState().projectId !== projectId)
                  return;

                const store = useWorkspaceStore.getState();
                const messageId = `proposal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                proposalProjectIdsRef.current.set(messageId, projectId);
                setChatMessages(prev => [
                  ...prev,
                  {
                    id: messageId,
                    role: "assistant",
                    content: "コード変更案を作成しました。内容を確認して適用または破棄してください。",
                    proposal: buildChatProposal(code, store.files),
                  },
                ]);
              }
              finally {
                finishChatRequest();
              }
            },
            onDone: (payload) => {
              const awaitingCodegenResult = payload.phase === "codegen_done"
                && !!payload.codegen_job_id
                && !payload.codegen_error;
              if (payload.codegen_error) {
                setChatMessages(prev => [
                  ...prev,
                  {
                    id: `error-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    role: "assistant",
                    content: `エラー: ${payload.codegen_error}`,
                  },
                ]);
              }
              else if (payload.content && payload.phase === "chat_done") {
                const content = payload.content;
                setChatMessages(prev => [
                  ...prev,
                  {
                    id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    role: "assistant",
                    content,
                  },
                ]);
              }
              if (!awaitingCodegenResult) {
                finishChatRequest();
              }
            },
            onFailed: (payload) => {
              const message = payload.error ?? "失敗しました";
              setChatMessages(prev => [
                ...prev,
                {
                  id: `error-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                  role: "assistant",
                  content: `エラー: ${message}`,
                },
              ]);
              finishChatRequest();
            },
          },
        );

        inFlightCodegenControllersRef.current.set(jobId, handle);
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
        setIsChatLoading(false);
      });
  }, [getOrCreateConversationId]);

  const handleAcceptProposal = useCallback((messageId: string) => {
    const message = chatMessagesRef.current.find(m => m.id === messageId);
    if (!message?.proposal || message.proposal.status !== "pending")
      return;

    const proposalProjectId = proposalProjectIdsRef.current.get(messageId);
    const store = useWorkspaceStore.getState();
    if (!proposalProjectId || store.projectId !== proposalProjectId) {
      logEditorEvent("warn", "editor.chat.proposal.accept_blocked", {
        projectId: store.projectId,
        proposalProjectId,
        messageId,
      });
      return;
    }

    applyChatCodeChanges(
      {
        explanation: message.proposal.explanation,
        files: message.proposal.files.map(file => ({
          action: file.action,
          path: file.path,
          content: file.content,
        })),
      },
      {
        createFile: store.createFile,
        updateFile: store.updateFile,
        deleteFile: store.deleteFile,
      },
    );
    onApplyWorkspaceToTimelineRef.current();

    setChatMessages(prev => prev.map(msg => msg.id === messageId && msg.proposal
      ? { ...msg, proposal: { ...msg.proposal, status: "accepted" } }
      : msg));

    // 決定済みの提案は切替ガードでの照合対象ではなくなるため、
    // messageId→projectId のエントリを削除する（単調増加を防ぐ）。
    proposalProjectIdsRef.current.delete(messageId);

    logEditorEvent("info", "editor.chat.proposal.decided", {
      projectId: store.projectId,
      messageId,
      decision: "accepted",
      fileCount: message.proposal.files.length,
    });
    // TODO(#7): 嗜好学習 API の I/F 確定後、この決定イベントを API 呼び出しへ接続する。
  }, []);

  const handleRejectProposal = useCallback((messageId: string) => {
    const message = chatMessagesRef.current.find(m => m.id === messageId);
    if (!message?.proposal || message.proposal.status !== "pending")
      return;

    const projectId = useWorkspaceStore.getState().projectId;
    setChatMessages(prev => prev.map(msg => msg.id === messageId && msg.proposal
      ? { ...msg, proposal: { ...msg.proposal, status: "rejected" } }
      : msg));

    // 決定済みの提案は切替ガードでの照合対象ではなくなるため、
    // messageId→projectId のエントリを削除する（単調増加を防ぐ）。
    proposalProjectIdsRef.current.delete(messageId);

    logEditorEvent("info", "editor.chat.proposal.decided", {
      projectId,
      messageId,
      decision: "rejected",
      fileCount: message.proposal.files.length,
    });
    // TODO(#7): 嗜好学習 API の I/F 確定後、この決定イベントを API 呼び出しへ接続する。
  }, []);

  const handleRestoreSnapshot = useCallback((snapshot: ChatRestoreSnapshot) => {
    if (snapshot.workspaceSnapshot) {
      useWorkspaceStore.getState().restoreFiles(snapshot.workspaceSnapshot);
    }
    restoreTimelineClipsRef.current(structuredClone(snapshot.timelineSnapshot));
    onApplyWorkspaceToTimelineRef.current();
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
    setMarkers,
    showAddMarkerDialog,
    setShowAddMarkerDialog,
    handleViewChange,
    handleTogglePanel,
    handleSendChatMessage,
    handleAcceptProposal,
    handleRejectProposal,
    handleRestoreSnapshot,
    handleAddMarker,
    handleMarkerClick,
    handleMarkerDelete,
    handleMarkerUpdate,
  };
}
