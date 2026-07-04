"use client";

import type * as React from "react";
import type { PlaybackRate } from "../../../constants";
import type { UploadSubDir } from "../../../services/artifact-storage";
import type { HighlightRegion, Marker, MediaItem, TimelineClip } from "../../../types";
import type { HighlightsResult } from "../../panels/services/analyze-api";
import { Info, MessageSquare } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Panel, PanelGroup, PanelResizeHandle } from "react-resizable-panels";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ASPECT_RATIOS, PANEL_LAYOUT_CONSTANTS, PLAYBACK_CONSTANTS } from "../../../constants";
import { uploadToArtifactStorage } from "../../../services/artifact-storage";
import { ErrorBoundary } from "../../../shared/components/error-boundary";
import { EditorInitLoadingScreen } from "../../../shared/components/loading-skeleton";
import { PanelErrorBoundary } from "../../../shared/components/panel-error-boundary";
import { ShortcutsModal } from "../../../shared/components/shortcuts-modal";
import { logEditorEvent, toErrorMessage } from "../../../shared/utils/editor-logger";
import { ExportDialog } from "../../export/components/export-dialog";
import { useExportActions, useExportPolling } from "../../export/hooks/use-export";
import { useExportStore } from "../../export/state/export-store";
import { EditorChat } from "../../panels/components/editor-chat";
import { InspectorPanel } from "../../panels/components/inspector-panel";
import { PanelAnalysis } from "../../panels/components/panel-analysis";
import { PanelAudio } from "../../panels/components/panel-audio";
import { PanelErrors } from "../../panels/components/panel-errors";
import { PanelFavorites } from "../../panels/components/panel-favorites";
import { PanelMedia } from "../../panels/components/panel-media";
import { PanelPresets } from "../../panels/components/panel-presets";
import { PanelText } from "../../panels/components/panel-text";
import { SettingsPanel } from "../../panels/components/settings-panel";
import { PreviewPlayer } from "../../preview/components/preview-player";
import { usePreviewFullscreen } from "../../preview/hooks/use-preview-fullscreen";
import { resolveMediaItemUrl } from "../../preview/utils/resolve-media-urls";
import { useEditorPlayback } from "../../project/hooks/use-editor-playback";
import { useEditorProjectId } from "../../project/hooks/use-editor-project";
import { toEditorProjectId } from "../../project/utils/project-id";
import { AddMarkerDialog } from "../../timeline/components/add-marker-dialog";
import { Timeline } from "../../timeline/components/timeline";
import { useTimelineKeyboard } from "../../timeline/hooks/use-timeline-keyboard";
import { createInitialTracks, useTimelineState } from "../../timeline/hooks/use-timeline-state";
import { getDefaultTextTrackId } from "../../timeline/utils/timeline-tracks";
import { useAutosave } from "../../workspace/hooks/use-autosave";
import { useEditorRuntime } from "../../workspace/hooks/use-editor-runtime";
import { useTimelineToCodeSync } from "../../workspace/hooks/use-timeline-to-code-sync";
import { applyWorkspaceToTimeline, useWorkspaceRemotionSync } from "../../workspace/hooks/use-workspace-remotion-sync";
import { flushNow as flushAutosave } from "../../workspace/state/autosave-scheduler";
import { useWorkspaceStore } from "../../workspace/state/workspace-store";
import { useEditorTab } from "../hooks/use-editor-tab";
import { useEditorUiState } from "../hooks/use-editor-ui-state";
import { EditorHeader } from "./header";
import { EditorSidebar } from "./sidebar";
import { SidebarPanelWrapper } from "./sidebar-panel-wrapper";
import { StatusBar } from "./status-bar";

const CodeEditor = dynamic(
  () => import("../../workspace/components/code-editor").then(m => ({ default: m.CodeEditor })),
  { ssr: false },
);

export const Editor: React.FC = () => {
  const projectId = useEditorProjectId();
  const logProjectId = toEditorProjectId(projectId);
  const isScratchMode = !projectId;

  // Export
  const exportStatus = useExportStore(s => s.status);
  const exportActions = useExportActions(projectId ?? null);
  useExportPolling();
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);

  const hydrateWorkspace = useWorkspaceStore(s => s.hydrateWorkspace);
  const remoteSaveState = useWorkspaceStore(s => s.remoteSaveState);
  const lastRemoteSavedAt = useWorkspaceStore(s => s.lastRemoteSavedAt);
  const pendingImportObjectUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    void hydrateWorkspace(logProjectId);
  }, [logProjectId, hydrateWorkspace]);

  useEffect(() => {
    const pendingImportObjectUrls = pendingImportObjectUrlsRef.current;
    return () => {
      pendingImportObjectUrls.forEach(url => URL.revokeObjectURL(url));
      pendingImportObjectUrls.clear();
    };
  }, []);

  const [defaultDuration, setDefaultDuration] = useState(5);
  const [projectSettings, setProjectSettings] = useState({ showWaveforms: true });
  const [bottomPanelTab, setBottomPanelTab] = useState<"timeline" | "errors">("timeline");
  const timeline = useTimelineState({});
  const {
    media,
    setMedia,
    mediaMap,
    tracks,
    setTracks,
    timelineClips,
    setTimelineClips,
    timelineDuration,
    selectedClipIds,
    zoomLevel,
    tool,
    setTool,
    history,
    future,
    undo,
    redo,
    commitTimelineChange,
    handleClipUpdate,
    handleTrackUpdate,

    handleSelectClips,
    handleZoomChange,
    handleAddToTimeline,
    isMediaUsedInTimeline,
    handleRemoveMedia,
    handleSplitClip,
    handleDeleteClip,
    handleDuplicateClip,
    handleCopySelectedClips,
    handleCutSelectedClips,
    handlePasteClipboard,
    handleOverwriteClips,
    beginDragSnapshot,
    commitDragSnapshot,
  } = timeline;

  const activeFilePath = useWorkspaceStore(s => s.activeFilePath);
  const workspaceFiles = useWorkspaceStore(s => s.files);
  const { editorTab, setEditorTab } = useEditorTab(activeFilePath);
  const fps = PLAYBACK_CONSTANTS.DEFAULT_FPS;
  const effectiveDuration = Math.max(timelineDuration, defaultDuration);
  const { currentTime, isPlaying, setCurrentTime, setIsPlaying, handleSeek } = useEditorPlayback(effectiveDuration);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  const {
    containerRef: previewFullscreenContainerRef,
    isFullscreen: isPreviewFullscreen,
    toggleFullscreen: togglePreviewFullscreen,
  } = usePreviewFullscreen();

  const resetCurrentTime = useCallback(() => {
    setCurrentTime(0);
  }, [setCurrentTime]);
  const lastAppliedSignatureRef = useRef<string | null>(null);
  const setMarkersRef = useRef<React.Dispatch<React.SetStateAction<Marker[]>> | null>(null);
  // useTimelineToCodeSync が「非空の clips を一度でも観測したか」を追跡する専用 ref。
  // 「初期化中の空 timeline」と「ユーザーが全クリップを削除した空」を区別するために
  // 使う (詳細は use-timeline-to-code-sync.ts の型コメント参照)。
  const hasSyncedNonEmptyRef = useRef(false);

  const handleApplyWorkspaceToTimeline = useCallback(() => {
    void applyWorkspaceToTimeline({
      workspaceFiles: useWorkspaceStore.getState().files,
      fps,
      setMedia,
      setTimelineClips,
      setMarkers: setMarkersRef.current ?? undefined,
      setTracks,
      resetCurrentTime,
      lastAppliedSignatureRef,
    }).catch((error: unknown) => {
      logEditorEvent("error", "editor.workspace.apply_to_timeline_failed", {
        projectId: logProjectId,
        trigger: "manual-apply",
        error: toErrorMessage(error),
      });
    });
  }, [fps, setMedia, setTimelineClips, setTracks, resetCurrentTime, logProjectId]);

  const handleSplitSelectedClipAtPlayhead = useCallback(() => {
    const selectedClip = timelineClips.find(
      clip =>
        selectedClipIds.includes(clip.id)
        && currentTime > clip.start
        && currentTime < clip.start + clip.duration,
    );
    if (!selectedClip)
      return;

    handleSplitClip(selectedClip.id, currentTime);
  }, [currentTime, handleSplitClip, selectedClipIds, timelineClips]);

  // コードエディタの「反映」ボタン用にコールバックを workspace store に登録
  useEffect(() => {
    useWorkspaceStore.getState().setOnApplyToTimeline(handleApplyWorkspaceToTimeline);
    return () => {
      useWorkspaceStore.getState().setOnApplyToTimeline(null);
    };
  }, [handleApplyWorkspaceToTimeline]);

  const {
    activeView,
    isPanelOpen,
    setIsPanelOpen,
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
    rightPanelTab,
    setRightPanelTab,
    chatMessages,
    isChatLoading,
    markers,
    setMarkers,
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
  } = useEditorUiState({
    onSeek: handleSeek,
    storageKey: logProjectId,
    getTimelineClips: () => timelineClips,
    restoreTimelineClips: (clips: TimelineClip[]) => commitTimelineChange(() => clips),
    onApplyWorkspaceToTimeline: handleApplyWorkspaceToTimeline,
  });
  setMarkersRef.current = setMarkers;
  const {
    buildError,
    isBuilding,
    stopBuild,
  } = useEditorRuntime(workspaceFiles, logProjectId);

  useTimelineKeyboard({
    clips: timelineClips,
    tracks,
    selectedClipIds,
    currentTime,
    duration: effectiveDuration,
    onTogglePlayback: () => setIsPlaying(p => !p),
    onStop: () => setIsPlaying(false),
    onSeek: handleSeek,
    onDeleteClip: handleDeleteClip,
    onDuplicateClip: handleDuplicateClip,
    onSelectClips: handleSelectClips,
    onClipUpdate: handleClipUpdate,
    onUndo: undo,
    onRedo: redo,
    onCopy: handleCopySelectedClips,
    onCut: handleCutSelectedClips,
    onPaste: handlePasteClipboard,
    onSplitAtPlayhead: handleSplitSelectedClipAtPlayhead,
    onToggleRazorTool: () => setTool(t => (t === "razor" ? "select" : "razor")),
    onShowShortcuts: () => setIsShortcutsOpen(true),
  });

  const aspectRatio = ASPECT_RATIOS[0];
  const compositionWidth = aspectRatio.width;
  const compositionHeight = aspectRatio.height;
  const durationInFrames = Math.max(1, Math.round(effectiveDuration * fps));

  const hydrationState = useWorkspaceStore(s => s.hydrationState);
  const [highlights, setHighlights] = useState<HighlightRegion[]>([]);

  const handleHighlightsLoaded = useCallback((result: HighlightsResult | null) => {
    if (!result) {
      setHighlights([]);
      return;
    }
    setHighlights(result.highlights.map(h => ({
      startMs: h.start_ms,
      endMs: h.end_ms,
      source: h.source,
      zScoreMax: h.z_score_max,
      metricMax: h.metric_max,
    })));
  }, []);

  // プロジェクト切替時のみローカル state をリセットする。レンダー中に
  // 前回値と比較して setState する React 推奨パターン (Resetting all state when
  // a prop changes) を使い、useEffect での setState 連鎖を避ける。
  const [prevLogProjectId, setPrevLogProjectId] = useState(logProjectId);
  if (prevLogProjectId !== logProjectId) {
    setPrevLogProjectId(logProjectId);
    setMedia([]);
    setTimelineClips([]);
    setTracks(createInitialTracks());
    setMarkers([]);
    setHighlights([]);
    lastAppliedSignatureRef.current = null;
    hasSyncedNonEmptyRef.current = false;
    resetCurrentTime();
  }

  useWorkspaceRemotionSync({
    activeFilePath,
    workspaceFiles,
    fps,
    setMedia,
    setTimelineClips,
    setMarkers,
    setTracks,
    resetCurrentTime,
    lastAppliedSignatureRef,
  });

  // 自動保存のため、コードタブ表示の有無に関わらず timeline 変更を files へ常時同期する。
  // syncTimelineToCode は既存クリップファイルでは CLIP_PROPS ブロックのみ差し替え、
  // レンダラ本体 (LLM やコードエディタによるカスタム) は保持するため、常時同期しても
  // ユーザー/LLM の編集は失われない (timeline-data-codegen.ts の patchClipPropsBlock 参照)。
  useTimelineToCodeSync({
    clips: timelineClips,
    tracks,
    media,
    markers,
    fps,
    lastAppliedSignatureRef,
    hydrationState,
    enabled: true,
    hasSyncedNonEmptyRef,
  });

  useAutosave({
    clips: timelineClips,
    tracks,
    media,
    markers,
    fps,
    lastAppliedSignatureRef,
  });

  const uploadAndReplaceUrl = useCallback((mediaId: string, file: File, blobUrl: string, subDir: UploadSubDir) => {
    // アップロード中ステータスに設定
    setMedia(prev => prev.map(m =>
      m.id === mediaId ? { ...m, status: "uploading" } : m,
    ));

    uploadToArtifactStorage(file, projectId ?? null, subDir).then((result) => {
      if (result) {
        URL.revokeObjectURL(blobUrl);
        setMedia(prev => prev.map(m =>
          m.id === mediaId ? { ...m, url: result.url, objectKey: result.objectKey, status: "ready" } : m,
        ));
      }
      else {
        // projectId なし（scratch）の場合は null が返る → ready のまま
        setMedia(prev => prev.map(m =>
          m.id === mediaId && m.status === "uploading" ? { ...m, status: "ready" } : m,
        ));
      }
    }).catch((error: unknown) => {
      // 原因追跡のため生の error を必ずログに出す（toast は UI 向けサマリ）。
      console.error(`[upload] ${file.name} のアップロードに失敗しました`, error);
      setMedia(prev => prev.map(m =>
        m.id === mediaId ? { ...m, status: "error" } : m,
      ));
      const reason = error instanceof Error ? error.message : String(error);
      toast.error(`アップロード失敗: ${file.name}`, { description: reason });
    });
  }, [setMedia, projectId]);

  const importFile = useCallback((file: File, onCreated?: (item: MediaItem) => void) => {
    const url = URL.createObjectURL(file);
    pendingImportObjectUrlsRef.current.add(url);
    const type: MediaItem["type"] = file.type.startsWith("video/")
      ? "video"
      : file.type.startsWith("audio/")
        ? "audio"
        : "image";
    const subDir: UploadSubDir = type === "audio" ? "audio" : "media";

    if (type === "video" || type === "audio") {
      const el = document.createElement(type);
      el.src = url;
      const cleanup = () => {
        el.onloadedmetadata = null;
        el.onerror = null;
      };
      el.onloadedmetadata = () => {
        cleanup();
        pendingImportObjectUrlsRef.current.delete(url);
        const newItem: MediaItem = {
          id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          url,
          prompt: file.name,
          duration: el.duration,
          aspectRatio: type === "video"
            ? `${(el as HTMLVideoElement).videoWidth}:${(el as HTMLVideoElement).videoHeight}`
            : "16:9",
          status: "ready",
          type,
          resolution: type === "video"
            ? { width: (el as HTMLVideoElement).videoWidth, height: (el as HTMLVideoElement).videoHeight }
            : undefined,
        };
        setMedia(prev => [...prev, newItem]);
        onCreated?.(newItem);
        uploadAndReplaceUrl(newItem.id, file, url, subDir);
      };
      el.onerror = () => {
        cleanup();
        pendingImportObjectUrlsRef.current.delete(url);
        URL.revokeObjectURL(url);
      };
    }
    else {
      pendingImportObjectUrlsRef.current.delete(url);
      const newItem: MediaItem = {
        id: `media-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        url,
        prompt: file.name,
        duration: 5,
        aspectRatio: "16:9",
        status: "ready",
        type: "image",
      };
      setMedia(prev => [...prev, newItem]);
      onCreated?.(newItem);
      uploadAndReplaceUrl(newItem.id, file, url, subDir);
    }
  }, [setMedia, uploadAndReplaceUrl]);

  const handleImportFile = useCallback((file: File) => {
    importFile(file);
  }, [importFile]);

  const { handleAddToTimelineAt } = timeline;

  const handleDropFilesToTimeline = useCallback((files: File[], trackId: string, dropTime: number) => {
    let currentStart = dropTime;
    for (const file of files) {
      const capturedStart = currentStart;
      importFile(file, (item) => {
        handleAddToTimelineAt(item, trackId, capturedStart);
      });
      currentStart += 5;
    }
  }, [importFile, handleAddToTimelineAt]);

  const handleDropMediaToTimeline = useCallback((mediaId: string, trackId: string, time: number) => {
    const item = media.find(m => m.id === mediaId);
    if (item) {
      handleAddToTimelineAt(item, trackId, time);
    }
  }, [media, handleAddToTimelineAt]);

  const [removeMediaTarget, setRemoveMediaTarget] = useState<MediaItem | null>(null);

  const handleRemoveMediaRequest = useCallback(
    (item: MediaItem) => {
      if (isMediaUsedInTimeline(item.id)) {
        setRemoveMediaTarget(item);
        return;
      }
      handleRemoveMedia(item);
    },
    [isMediaUsedInTimeline, handleRemoveMedia],
  );

  const confirmRemoveMedia = useCallback(() => {
    if (!removeMediaTarget)
      return;
    handleRemoveMedia(removeMediaTarget);
    setRemoveMediaTarget(null);
  }, [removeMediaTarget, handleRemoveMedia]);

  // メディアパネルの「再試行」ボタンから呼ばれる。objectKey を元に署名 URL を
  // 再取得するだけで、状態遷移ロジック（ジョブ制御等）は伴わないため
  // フロントエンドで完結させて良い操作。
  const handleRetryMedia = useCallback((item: MediaItem) => {
    if (!item.objectKey)
      return;
    resolveMediaItemUrl(item)
      .then((resolved) => {
        // status は無条件で "ready" に戻す。実際にロードできるかの最終判定は
        // MediaThumbnail 側の onError が担う（失敗すれば再びエラー表示になる）。
        setMedia(prev => prev.map(m => (m.id === item.id ? { ...resolved, status: "ready" } : m)));
      })
      .catch((error: unknown) => {
        console.error(`[media] ${item.id} の取得再試行に失敗しました`, error);
        const reason = error instanceof Error ? error.message : String(error);
        toast.error("メディアの取得に失敗しました", { description: reason });
      });
  }, [setMedia]);

  // --- 初回ロード完了判定 ---
  // hydration 完了まではロード画面を表示（プレビューは inputProps 駆動なのでビルド待ち不要）
  if (hydrationState !== "ready") {
    return <EditorInitLoadingScreen step="hydration" />;
  }

  return (
    <SidebarProvider
      className="h-screen overflow-hidden"
      defaultOpen={true}
      style={
        {
          "--sidebar-width": "4.5rem",
          "--sidebar-width-icon": "3rem",
        } as React.CSSProperties
      }
    >
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-(--surface-0) font-sans text-(--text-secondary) selection:bg-(--accent-muted)">
        {/* Main editor row */}
        <div className="flex min-h-0 flex-1">
          {/* Modals */}
          <ShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />

          <EditorSidebar
            activeView={activeView}
            isPanelOpen={isPanelOpen}
            onViewChange={handleViewChange}
            onTogglePanel={handleTogglePanel}
            onMediaFileDrop={handleImportFile}
          />

          {/* Main Content Area */}
          <SidebarInset className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <EditorHeader
              onShowShortcuts={() => setIsShortcutsOpen(true)}
              isPanelOpen={isPanelOpen}
              onTogglePanel={() => setIsPanelOpen(p => !p)}
              isScratchMode={isScratchMode}
              onExport={() => setIsExportDialogOpen(true)}
              isExporting={exportStatus !== "idle" && exportStatus !== "done" && exportStatus !== "failed" && exportStatus !== "cancelled" && exportStatus !== "dlq"}
            />

            <PanelGroup
              autoSaveId={PANEL_LAYOUT_CONSTANTS.STORAGE_KEY}
              direction="horizontal"
              className="relative flex flex-1 overflow-hidden"
            >
              <SidebarPanelWrapper
                isPanelOpen={isPanelOpen}
                isCinemaMode={isCinemaMode}
                setIsPanelOpen={setIsPanelOpen}
              >
                <ErrorBoundary componentName="EditorSidebarPanels" projectId={logProjectId}>
                  {activeView === "media" && (
                    <PanelErrorBoundary fallbackTitle="Media Error" componentName="PanelMedia" projectId={logProjectId}>
                      <PanelMedia
                        media={media}
                        selectedId={selectedClipIds[0] ?? null}
                        onSelect={() => {}}
                        onAddToTimeline={handleAddToTimeline}
                        onImport={handleImportFile}
                        onRemove={handleRemoveMediaRequest}
                        favoriteMediaIds={favoriteMediaIds}
                        onToggleFavorite={toggleFavoriteMedia}
                        onRetryMedia={handleRetryMedia}
                      />
                    </PanelErrorBoundary>
                  )}
                  {activeView === "audio" && (
                    <PanelErrorBoundary fallbackTitle="Audio Error" componentName="PanelAudio" projectId={logProjectId}>
                      <PanelAudio
                        media={media}
                        selectedId={selectedClipIds[0] ?? null}
                        onSelect={() => {}}
                        onAddToTimeline={handleAddToTimeline}
                        onImport={handleImportFile}
                        onRemove={handleRemoveMediaRequest}
                      />
                    </PanelErrorBoundary>
                  )}
                  {activeView === "text" && (
                    <PanelErrorBoundary fallbackTitle="Text Error" componentName="PanelText" projectId={logProjectId}>
                      <PanelText
                        selectedId={selectedTextPresetId}
                        onSelect={p => setSelectedTextPresetId(p.id)}
                        onAddToTimeline={(preset) => {
                          const trackId = getDefaultTextTrackId(timeline.tracks);
                          timeline.handleAddTextClip(trackId, currentTime, preset.overlay);
                        }}
                      />
                    </PanelErrorBoundary>
                  )}
                  {activeView === "presets" && (
                    <PanelErrorBoundary fallbackTitle="Text Presets Error" componentName="PanelPresets" projectId={logProjectId}>
                      <PanelPresets
                        onAddToTimeline={(preset) => {
                          const trackId = getDefaultTextTrackId(timeline.tracks);
                          timeline.handleAddTextClip(trackId, currentTime, preset.overlay);
                        }}
                      />
                    </PanelErrorBoundary>
                  )}
                  {activeView === "favorites" && (
                    <PanelErrorBoundary fallbackTitle="Favorites Error" componentName="PanelFavorites" projectId={logProjectId}>
                      <PanelFavorites
                        media={media}
                        favoriteMediaIds={favoriteMediaIds}
                        selectedId={selectedClipIds[0] ?? null}
                        onSelect={() => {}}
                        onAddToTimeline={handleAddToTimeline}
                        onRemoveFromFavorites={item => toggleFavoriteMedia(item.id)}
                        onRemove={handleRemoveMediaRequest}
                        onClose={() => setIsPanelOpen(false)}
                      />
                    </PanelErrorBoundary>
                  )}
                  {activeView === "analysis" && (
                    <PanelErrorBoundary fallbackTitle="Analysis Error" componentName="PanelAnalysis" projectId={logProjectId}>
                      <PanelAnalysis
                        media={media}
                        projectId={logProjectId}
                        onClose={() => setIsPanelOpen(false)}
                        onHighlightsLoaded={handleHighlightsLoaded}
                      />
                    </PanelErrorBoundary>
                  )}
                  {activeView === "settings" && (
                    <PanelErrorBoundary fallbackTitle="Settings Error" componentName="PanelSettings" projectId={logProjectId}>
                      <SettingsPanel
                        defaultDuration={defaultDuration}
                        onDurationChange={setDefaultDuration}
                        projectSettings={projectSettings}
                        onSettingsChange={settings => setProjectSettings({ showWaveforms: settings.showWaveforms ?? true })}
                      />
                    </PanelErrorBoundary>
                  )}
                </ErrorBoundary>
              </SidebarPanelWrapper>

              {/* Main preview area */}
              <Panel
                id="editor-center-panel"
                order={1}
                minSize={PANEL_LAYOUT_CONSTANTS.CENTER_MIN_SIZE}
                className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-(--surface-0)"
              >
                {/* Tab bar (only when a file is active) */}
                {activeFilePath && (
                  <div className="flex h-9 shrink-0 items-center gap-0 border-b border-(--border-subtle) bg-(--surface-0)">
                    <button
                      type="button"
                      onClick={() => setEditorTab("code")}
                      className={`h-full px-4 text-xs font-medium transition-colors ${
                        editorTab === "code"
                          ? "border-b-2 border-(--accent-primary) text-(--text-primary)"
                          : "text-(--text-secondary) hover:text-(--text-primary)"
                      }`}
                    >
                      コード
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorTab("preview")}
                      className={`h-full px-4 text-xs font-medium transition-colors ${
                        editorTab === "preview"
                          ? "border-b-2 border-(--accent-primary) text-(--text-primary)"
                          : "text-(--text-secondary) hover:text-(--text-primary)"
                      }`}
                    >
                      プレビュー
                    </button>
                  </div>
                )}

                {/*
                  シネマモード中は下の timeline Panel (editor-timeline-panel) が
                  アンマウントされ、このグループの子 Panel は preview 1 枚だけになる
                  （2 枚 → 1 枚）。react-resizable-panels は autoSaveId のレイアウトを
                  「その時点でマウントされている Panel の id 配列」をキーにして分離保存する
                  ため、preview/timeline 双方に id + order を明示している限り、パネル数が
                  2→1 に変わっても保存済みレイアウトは壊れず、シネマモード解除時に
                  editor-timeline-panel の高さがそのまま復元される。この Panel から
                  id を外すと、シネマ ON/OFF の度にレイアウトの保存キーが変わってしまい
                  復元されなくなるため、id は必ず明示的に指定し続けること。
                */}
                <PanelGroup
                  autoSaveId={`${PANEL_LAYOUT_CONSTANTS.STORAGE_KEY}:center`}
                  direction="vertical"
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <Panel
                    id="editor-preview-panel"
                    order={0}
                    minSize={PANEL_LAYOUT_CONSTANTS.PREVIEW_MIN_SIZE}
                    className="flex min-h-0 flex-col"
                  >
                    {/* Code Editor (shown when tab is "code" and file is active) */}
                    {activeFilePath && editorTab === "code" && (
                      <PanelErrorBoundary fallbackTitle="Code Editor Error" componentName="CodeEditor" projectId={logProjectId}>
                        <CodeEditor />
                      </PanelErrorBoundary>
                    )}

                    {/* Preview Player (shown when tab is "preview" or no file active) */}
                    {(!activeFilePath || editorTab === "preview") && (
                      <PanelErrorBoundary fallbackTitle="Preview Error" componentName="PreviewPlayer" projectId={logProjectId}>
                        <PreviewPlayer
                          isPlaying={isPlaying}
                          currentTime={currentTime}
                          playerZoom={playerZoom}
                          onToggleCinemaMode={() => setIsCinemaMode(p => !p)}
                          isSafeGuidesVisible={isSafeGuidesVisible}
                          onToggleSafeGuides={() => setIsSafeGuidesVisible(p => !p)}
                          timelineClips={timelineClips}
                          tracks={tracks}
                          mediaMap={mediaMap}
                          onTimeChange={setCurrentTime}
                          onPlayStateChange={setIsPlaying}
                          onZoomReset={() => setPlayerZoom(1)}
                          compositionWidth={compositionWidth}
                          compositionHeight={compositionHeight}
                          fps={fps}
                          durationInFrames={durationInFrames}
                          playbackRate={playbackRate}
                          fullscreenContainerRef={previewFullscreenContainerRef}
                          selectedClipIds={selectedClipIds}
                          onSelectClips={handleSelectClips}
                          onClipUpdate={handleClipUpdate}
                        />
                      </PanelErrorBoundary>
                    )}
                  </Panel>

                  {/* Timeline / エラー 切り替えパネル（シネマモード中は非表示） */}
                  {!isCinemaMode && (
                    <>
                      <PanelResizeHandle
                        id="timeline-resize-handle"
                        aria-label="タイムラインの高さを調整"
                        className="group relative h-1.5 shrink-0 cursor-n-resize bg-transparent transition-colors hover:bg-(--accent-primary)/40 focus-visible:bg-(--accent-primary)/40 data-resize-handle-active:bg-(--accent-primary)/40"
                      >
                        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-(--border-default) group-hover:bg-(--accent-primary)/60" />
                      </PanelResizeHandle>
                      <Panel
                        id="editor-timeline-panel"
                        order={1}
                        minSize={PANEL_LAYOUT_CONSTANTS.TIMELINE_MIN_SIZE}
                        maxSize={PANEL_LAYOUT_CONSTANTS.TIMELINE_MAX_SIZE}
                        defaultSize={PANEL_LAYOUT_CONSTANTS.TIMELINE_DEFAULT_SIZE}
                        className="flex flex-col border-t border-(--border-subtle)"
                      >
                        <PanelErrorBoundary fallbackTitle="Timeline Error" componentName="Timeline" projectId={logProjectId}>
                          <Timeline
                            tracks={tracks}
                            clips={timelineClips}
                            mediaMap={mediaMap}
                            currentTime={currentTime}
                            duration={effectiveDuration}
                            zoomLevel={zoomLevel}
                            selectedClipIds={selectedClipIds}
                            tool={tool}
                            isPlaying={isPlaying}
                            isLooping={isLooping}
                            playbackRate={playbackRate}
                            isPreviewFullscreen={isPreviewFullscreen}
                            onPlaybackRateChange={setPlaybackRate}
                            onTogglePreviewFullscreen={togglePreviewFullscreen}
                            onPlayPause={() => setIsPlaying(p => !p)}
                            onToggleLoop={() => setIsLooping(l => !l)}
                            onSeek={handleSeek}
                            onZoomChange={handleZoomChange}
                            onToolChange={setTool}
                            onSelectClips={handleSelectClips}
                            onClipUpdate={handleClipUpdate}
                            onTrackUpdate={handleTrackUpdate}
                            showWaveforms={projectSettings.showWaveforms}

                            onSplitClip={handleSplitClip}
                            onDeleteClip={handleDeleteClip}
                            onDuplicateClip={handleDuplicateClip}
                            onDragStart={beginDragSnapshot}
                            onDragEnd={commitDragSnapshot}
                            historyCount={history.length}
                            futureCount={future.length}
                            onUndo={undo}
                            onRedo={redo}
                            onShowShortcuts={() => setIsShortcutsOpen(true)}
                            markers={markers}
                            onAddMarker={() => setShowAddMarkerDialog(true)}
                            onMarkerClick={handleMarkerClick}
                            onMarkerDelete={handleMarkerDelete}
                            onMarkerUpdate={handleMarkerUpdate}
                            highlights={highlights}
                            onOverwriteClips={handleOverwriteClips}
                            onDropFiles={handleDropFilesToTimeline}
                            onDropMedia={handleDropMediaToTimeline}
                            onDropTextPreset={(overlay, trackId, time) => {
                              timeline.handleAddTextClip(trackId, time, overlay);
                            }}
                            onOpenInspector={() => setRightPanelTab("inspector")}
                            activeTab={bottomPanelTab}
                            onTabChange={v => setBottomPanelTab(v)}
                            errorCount={buildError?.trim() ? 1 : 0}
                          >
                            {bottomPanelTab === "errors" && (
                              <PanelErrors buildError={buildError} isBuilding={isBuilding} onStopBuild={stopBuild} />
                            )}
                          </Timeline>
                        </PanelErrorBoundary>
                      </Panel>
                    </>
                  )}
                </PanelGroup>
              </Panel>

              <PanelResizeHandle
                id="chat-resize-handle"
                aria-label="右パネルの幅を調整"
                className="group relative w-1.5 shrink-0 cursor-ew-resize bg-transparent transition-colors hover:bg-(--accent-primary)/40 focus-visible:bg-(--accent-primary)/40 data-resize-handle-active:bg-(--accent-primary)/40"
              >
                <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-(--border-default) group-hover:bg-(--accent-primary)/60" />
              </PanelResizeHandle>

              {/* Right: Chat + Inspector (tab-switched, resizable) */}
              <Panel
                id="editor-right-panel"
                order={2}
                minSize={PANEL_LAYOUT_CONSTANTS.CHAT_MIN_SIZE}
                maxSize={PANEL_LAYOUT_CONSTANTS.CHAT_MAX_SIZE}
                defaultSize={PANEL_LAYOUT_CONSTANTS.CHAT_DEFAULT_SIZE}
                className="flex h-full flex-col"
              >
                <PanelErrorBoundary fallbackTitle="Right Panel Error" componentName="RightPanel" projectId={logProjectId}>
                  <div className="flex h-full flex-col">
                    {/* Tab bar — Timeline toolbar 統一スタイル */}
                    <div className="flex h-9 shrink-0 items-center gap-1 border-b border-(--border-default) bg-(--surface-0) px-2">
                      <button
                        type="button"
                        onClick={() => setRightPanelTab("chat")}
                        className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                          rightPanelTab === "chat"
                            ? "bg-(--surface-2) text-white"
                            : "text-(--text-tertiary) hover:bg-(--surface-2)/50 hover:text-(--text-secondary)"
                        }`}
                      >
                        <MessageSquare className="size-3.5" aria-hidden />
                        チャット
                      </button>
                      <button
                        type="button"
                        onClick={() => setRightPanelTab("inspector")}
                        className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                          rightPanelTab === "inspector"
                            ? "bg-(--surface-2) text-white"
                            : "text-(--text-tertiary) hover:bg-(--surface-2)/50 hover:text-(--text-secondary)"
                        }`}
                      >
                        <Info className="size-3.5" aria-hidden />
                        詳細
                        {selectedClipIds.length > 0 && (
                          <span className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full bg-(--accent-primary)/20 text-xs font-semibold text-(--accent-primary)">
                            {selectedClipIds.length}
                          </span>
                        )}
                      </button>
                    </div>
                    {/* Tab content */}
                    <div className="flex min-h-0 flex-1 flex-col">
                      {rightPanelTab === "chat" && (
                        <EditorChat
                          messages={chatMessages}
                          onSendMessage={handleSendChatMessage}
                          onRestoreSnapshot={handleRestoreSnapshot}
                          isLoading={isChatLoading}
                        />
                      )}
                      {rightPanelTab === "inspector" && (
                        <InspectorPanel
                          selectedClipId={selectedClipIds[0] ?? null}
                          clips={timelineClips}
                          mediaMap={mediaMap}
                          onUpdateClip={handleClipUpdate}
                          tracks={tracks}
                          onDeleteClip={(id: string) => handleDeleteClip([id])}
                          onDuplicateClip={(id: string) => handleDuplicateClip([id])}
                          onSplitClip={handleSplitClip}
                          currentTime={currentTime}
                        />
                      )}
                    </div>
                  </div>
                </PanelErrorBoundary>
              </Panel>
            </PanelGroup>
          </SidebarInset>
        </div>

        <StatusBar
          totalDuration={effectiveDuration}
          clipCount={timelineClips.length}
          trackCount={tracks.length}
          zoomLevel={zoomLevel}
          uploadingCount={media.filter(m => m.status === "uploading").length}
          saveState={remoteSaveState}
          lastSavedAt={lastRemoteSavedAt}
          isBuilding={isBuilding}
        />

        {/* Export dialog */}
        <ExportDialog
          open={isExportDialogOpen}
          onOpenChange={setIsExportDialogOpen}
          onStartExport={async () => {
            // 自動保存スケジューラ経由で確実に最新状態を保存してからエクスポート開始。
            // beforeFlush 内で syncTimelineToCode が走るため、プレビュータブでの
            // 編集も保存対象に含まれる。
            // 保存に失敗した状態で export を投入すると古い artifact から
            // レンダされるため、必ず ok を確認して失敗時は中断する。
            const saved = await flushAutosave({ trigger: "export-prep" });
            if (!saved) {
              toast.error("自動保存に失敗したためエクスポートを開始できません", {
                description: "保存状態を確認してから再度お試しください",
              });
              return;
            }
            await exportActions.startExport();
          }}
          onCancel={exportActions.cancelExport}
          onRetry={exportActions.retryExport}
        />

        {/* Add marker dialog */}
        <AddMarkerDialog
          isOpen={showAddMarkerDialog}
          onClose={() => setShowAddMarkerDialog(false)}
          onAdd={handleAddMarker}
          time={currentTime}
        />

        {/* Remove media confirmation dialog */}
        <Dialog open={removeMediaTarget != null} onOpenChange={open => !open && setRemoveMediaTarget(null)}>
          <DialogContent className="border-(--border-default) bg-(--surface-1) sm:max-w-[460px]">
            <DialogHeader>
              <DialogTitle>メディアの削除</DialogTitle>
            </DialogHeader>
            <p className="py-2 text-sm text-(--text-secondary)">
              このメディアはタイムラインで使用されています。削除すると関連するクリップも削除されます。続行しますか？
            </p>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setRemoveMediaTarget(null)}>
                キャンセル
              </Button>
              <Button type="button" variant="destructive" onClick={confirmRemoveMedia}>
                削除
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </div>
    </SidebarProvider>
  );
};

export default Editor;
