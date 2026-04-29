"use client";

import type * as React from "react";
import type { UploadSubDir } from "../../../services/artifact-storage";
import type { HighlightRegion, MediaItem, TimelineClip } from "../../../types";
import type { CustomFontOption } from "../../panels/components/panel-text";
import type { HighlightsResult } from "../../panels/services/analyze-api";
import type { EditorTab } from "../hooks/use-editor-tab";
import { Info, MessageSquare } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ASPECT_RATIOS, PLAYBACK_CONSTANTS } from "../../../constants";
import { uploadToArtifactStorage } from "../../../services/artifact-storage";
import { ErrorBoundary } from "../../../shared/components/error-boundary";
import { EditorInitLoadingScreen } from "../../../shared/components/loading-skeleton";
import { PanelErrorBoundary } from "../../../shared/components/panel-error-boundary";
import { ShortcutsModal } from "../../../shared/components/shortcuts-modal";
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
import { useEditorPlayback } from "../../project/hooks/use-editor-playback";
import { useEditorProjectId } from "../../project/hooks/use-editor-project";
import { toEditorProjectId } from "../../project/utils/project-id";
import { AddMarkerDialog } from "../../timeline/components/add-marker-dialog";
import { Timeline } from "../../timeline/components/timeline";
import { useTimelineState } from "../../timeline/hooks/use-timeline-state";
import { PanelFiles } from "../../workspace/components/panel-files";
import { PanelSourceControl } from "../../workspace/components/panel-source-control";
import { useEditorRuntime } from "../../workspace/hooks/use-editor-runtime";
import { syncTimelineToCode, useTimelineToCodeSync } from "../../workspace/hooks/use-timeline-to-code-sync";
import { applyWorkspaceToTimeline, useWorkspaceRemotionSync } from "../../workspace/hooks/use-workspace-remotion-sync";
import { flushPendingWorkspaceSave } from "../../workspace/state/workspace-autosave";
import { useWorkspaceDiffStore } from "../../workspace/state/workspace-diff-store";
import { releaseWorkspaceTabLock } from "../../workspace/state/workspace-lock";
import { useWorkspaceStore } from "../../workspace/state/workspace-store";
import { useEditorResize } from "../hooks/use-editor-resize";
import { useEditorTab } from "../hooks/use-editor-tab";
import { useEditorUiState } from "../hooks/use-editor-ui-state";
import { getMediaRestoreIdentity, restoreWorkspaceAssets } from "../utils/restored-media";
import { EditorHeader } from "./header";
import { EditorSidebar } from "./sidebar";
import { SidebarPanelWrapper } from "./sidebar-panel-wrapper";
import { StatusBar } from "./status-bar";

const CodeEditor = dynamic(
  () => import("../../workspace/components/code-editor").then(m => ({ default: m.CodeEditor })),
  { ssr: false },
);

const WorkspaceDiffEditor = dynamic(
  () => import("../../workspace/components/diff-editor").then(m => ({ default: m.WorkspaceDiffEditor })),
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
  const createBinaryFile = useWorkspaceStore(s => s.createBinaryFile);
  const hasMultiTabConflict = useWorkspaceStore(s => s.hasMultiTabConflict);
  const remoteSaveState = useWorkspaceStore(s => s.remoteSaveState);
  const lastRemoteSavedAt = useWorkspaceStore(s => s.lastRemoteSavedAt);
  const remoteSaveError = useWorkspaceStore(s => s.remoteSaveError);
  const saveWorkspaceToServer = useWorkspaceStore(s => s.saveWorkspaceToServer);
  const pendingImportObjectUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    void hydrateWorkspace(logProjectId);
  }, [logProjectId, hydrateWorkspace]);

  useEffect(() => {
    const pendingImportObjectUrls = pendingImportObjectUrlsRef.current;
    return () => {
      pendingImportObjectUrls.forEach(url => URL.revokeObjectURL(url));
      pendingImportObjectUrls.clear();
      flushPendingWorkspaceSave();
      releaseWorkspaceTabLock();
    };
  }, []);

  const [defaultDuration, setDefaultDuration] = useState(5);
  const [bottomPanelTab, setBottomPanelTab] = useState<"timeline" | "errors">("timeline");
  const timeline = useTimelineState({});
  const {
    media,
    setMedia,
    mediaMap,
    tracks,

    timelineClips,
    setTimelineClips,
    timelineDuration,
    selectedClipIds,
    zoomLevel,
    setZoomLevel,
    tool,
    setTool,
    history,
    future,
    undo,
    redo,
    commitTimelineChange,
    handleClipUpdate,

    handleSelectClips,
    handleZoomChange,
    handleAddToTimeline,
    isMediaUsedInTimeline,
    handleRemoveMedia,
    handleSplitClip,
    handleDeleteClip,
    handleDuplicateClip,
    handleOverwriteClips,
    beginDragSnapshot,
    commitDragSnapshot,
  } = timeline;

  const activeFilePath = useWorkspaceStore(s => s.activeFilePath);
  const workspaceFiles = useWorkspaceStore(s => s.files);
  const { editorTab: rawEditorTab, setEditorTab } = useEditorTab(activeFilePath);

  const selectedDiffPath = useWorkspaceDiffStore(s => s.selectedDiffPath);

  // diff タブが選択されているが selectedDiffPath が null（revert 等で消えた）→ preview にフォールバック
  const editorTab: EditorTab = (rawEditorTab === "diff" && !selectedDiffPath) ? "preview" : rawEditorTab;
  const remoteSnapshot = useWorkspaceDiffStore(s => s.remoteSnapshot);
  const diffResult = useWorkspaceDiffStore(s => s.diffResult);
  const setSelectedDiffPath = useWorkspaceDiffStore(s => s.setSelectedDiffPath);

  const handleSelectDiffFile = useCallback((_path: string) => {
    setEditorTab("diff");
  }, [setEditorTab]);

  const handleCloseDiffEditor = useCallback(() => {
    setSelectedDiffPath(null);
    setEditorTab(activeFilePath ? "code" : "preview");
  }, [setSelectedDiffPath, setEditorTab, activeFilePath]);
  const fps = PLAYBACK_CONSTANTS.DEFAULT_FPS;
  const effectiveDuration = Math.max(timelineDuration, defaultDuration);
  const { currentTime, isPlaying, setCurrentTime, setIsPlaying, handleSeek } = useEditorPlayback(effectiveDuration);

  const resetCurrentTime = useCallback(() => {
    setCurrentTime(0);
  }, [setCurrentTime]);
  const lastAppliedSignatureRef = useRef<string | null>(null);

  const handleApplyWorkspaceToTimeline = useCallback(() => {
    applyWorkspaceToTimeline({
      workspaceFiles: useWorkspaceStore.getState().files,
      fps,
      setMedia,
      setTimelineClips,
      resetCurrentTime,
      lastAppliedSignatureRef,
    });
  }, [fps, setMedia, setTimelineClips, resetCurrentTime]);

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
  const { timelineHeight, sidebarWidth, chatPanelWidth, startTimelineResize, startSidebarResize, startChatResize } = useEditorResize({ setIsPanelOpen });
  const {
    buildError,
    isBuilding,
    stopBuild,
  } = useEditorRuntime(workspaceFiles, logProjectId);

  const aspectRatio = ASPECT_RATIOS[0];
  const compositionWidth = aspectRatio.width;
  const compositionHeight = aspectRatio.height;
  const durationInFrames = Math.max(1, Math.round(effectiveDuration * fps));

  const hydrationState = useWorkspaceStore(s => s.hydrationState);
  const hydratedMediaRef = useRef(false);
  const [restoredFonts, setRestoredFonts] = useState<CustomFontOption[]>([]);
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

  // プロジェクト切替時のみローカル state をリセットする。マウント時は
  // useState の初期値が既に空なので実行不要（無駄な再レンダー/副作用の連鎖を避ける）。
  const prevLogProjectIdRef = useRef(logProjectId);
  useEffect(() => {
    if (prevLogProjectIdRef.current === logProjectId)
      return;
    prevLogProjectIdRef.current = logProjectId;
    setMedia([]);
    setTimelineClips([]);
    setRestoredFonts([]);
    setHighlights([]);
    hydratedMediaRef.current = false;
    lastAppliedSignatureRef.current = null;
    resetCurrentTime();
  }, [logProjectId, setMedia, setTimelineClips, resetCurrentTime]);

  // ワークスペース hydration 完了後に public/ のバイナリを各パネルに復元
  // timeline-data.ts にクリップがある場合は useWorkspaceRemotionSync がメディアを上書きする
  useEffect(() => {
    if (hydrationState !== "ready" || hydratedMediaRef.current)
      return;
    hydratedMediaRef.current = true;

    let cancelled = false;
    const files = Array.from(useWorkspaceStore.getState().files.values())
      .filter(file => !!file.dataUrl)
      .map(file => ({
        path: file.path,
        dataUrl: file.dataUrl!,
        mimeType: file.mimeType,
        storageObjectKey: file.storageObjectKey,
      }));

    void restoreWorkspaceAssets(files).then(({ media: restoredMedia, fonts }) => {
      if (cancelled)
        return;

      if (restoredMedia.length > 0) {
        setMedia((prev) => {
          const existing = new Set(prev.map(getMediaRestoreIdentity));
          const missing = restoredMedia.filter(item => !existing.has(getMediaRestoreIdentity(item)));
          return missing.length > 0 ? [...prev, ...missing] : prev;
        });
      }
      if (fonts.length > 0) {
        setRestoredFonts(fonts);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [hydrationState, setMedia]);

  useWorkspaceRemotionSync({
    activeFilePath,
    workspaceFiles,
    fps,
    setMedia,
    setTimelineClips,
    resetCurrentTime,
    lastAppliedSignatureRef,
  });

  const isCodeEditorVisible = !!(activeFilePath && editorTab === "code");

  useTimelineToCodeSync({
    clips: timelineClips,
    tracks,
    media,
    fps,
    lastAppliedSignatureRef,
    hydrationState,
    enabled: isCodeEditorVisible,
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
        // ワークスペース public/ に署名付き URL でエントリを作成/更新
        const wsPath = `public/${subDir}/${file.name}`;
        const ws = useWorkspaceStore.getState();
        // blob URL が残っていれば解放
        const prev = ws.files.get(wsPath);
        if (prev?.dataUrl?.startsWith("blob:")) {
          URL.revokeObjectURL(prev.dataUrl);
        }
        ws.createBinaryFile(wsPath, result.url, file.type, result.objectKey);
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

  const handleImportFileWithWorkspaceSync = useCallback((file: File) => {
    const subDir = file.type.startsWith("audio/") ? "audio" : "media";
    importFile(file, (item) => {
      createBinaryFile(`public/${subDir}/${file.name}`, item.url, file.type);
    });
  }, [importFile, createBinaryFile]);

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

  const handleZoomToFit = useCallback(() => {
    setZoomLevel(40);
  }, [setZoomLevel]);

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

  // --- 初回ロード完了判定 ---
  // hydration 完了まではロード画面を表示（プレビューは inputProps 駆動なのでビルド待ち不要）
  if (hydrationState !== "ready") {
    return <EditorInitLoadingScreen step="hydration" />;
  }

  return (
    <SidebarProvider
      defaultOpen={true}
      style={
        {
          "--sidebar-width": "4.5rem",
          "--sidebar-width-icon": "3rem",
        } as React.CSSProperties
      }
    >
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-(--surface-0) font-sans text-neutral-200 selection:bg-(--accent-muted)">
        {/* Main editor row */}
        <div className="flex min-h-0 flex-1">
          {/* Modals */}
          <ShortcutsModal isOpen={isShortcutsOpen} onClose={() => setIsShortcutsOpen(false)} />

          <EditorSidebar
            activeView={activeView}
            isPanelOpen={isPanelOpen}
            onViewChange={handleViewChange}
            onTogglePanel={handleTogglePanel}
            onMediaFileDrop={handleImportFileWithWorkspaceSync}
          />

          {/* Main Content Area */}
          <SidebarInset className="flex max-h-[calc(100vh-28px)] min-h-[calc(100vh-28px)] min-w-0 flex-1 flex-col">
            <EditorHeader
              onShowShortcuts={() => setIsShortcutsOpen(true)}
              isPanelOpen={isPanelOpen}
              onTogglePanel={() => setIsPanelOpen(p => !p)}
              onSave={() => {
                // アップロード中のメディアは storageObjectKey が未確定のため
                // 保存すると manifest から除外され、再ロード時に失われる。
                // 完了を待たせる方が安全。
                if (media.some(m => m.status === "uploading")) {
                  toast.error("アップロード中のメディアがあります", {
                    description: "すべてのアップロードが完了してから保存してください",
                  });
                  return;
                }
                // useTimelineToCodeSync はコードエディタ表示中のみ自動同期するため、
                // プレビュータブでテキストクリップ等を編集したまま保存すると
                // src/clips/*.tsx や timeline-data.ts が古いままになる。
                // 保存直前に明示的に timeline → code へ同期する。
                syncTimelineToCode({
                  clips: timelineClips,
                  tracks,
                  media,
                  fps,
                  lastAppliedSignatureRef,
                });
                void saveWorkspaceToServer();
              }}
              isSaving={remoteSaveState === "saving"}
              savedAt={lastRemoteSavedAt}
              saveError={remoteSaveError}
              isScratchMode={isScratchMode}
              onExport={() => setIsExportDialogOpen(true)}
              isExporting={exportStatus !== "idle" && exportStatus !== "done" && exportStatus !== "failed" && exportStatus !== "cancelled" && exportStatus !== "dlq"}
            />

            <div className="relative flex flex-1 overflow-hidden">
              <SidebarPanelWrapper
                isPanelOpen={isPanelOpen}
                isCinemaMode={isCinemaMode}
                sidebarWidth={sidebarWidth}
                onResizeStart={e => startSidebarResize(e.clientX)}
              >
                {/* Sidebar panel */}
                {isPanelOpen && !isCinemaMode && (
                  <>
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
                            initialCustomFonts={restoredFonts}
                            onSelect={p => setSelectedTextPresetId(p.id)}
                            onAddToTimeline={(preset) => {
                              const trackId = timeline.tracks[0]?.id ?? "v1";
                              timeline.handleAddTextClip(trackId, currentTime, preset.overlay);
                            }}
                          />
                        </PanelErrorBoundary>
                      )}
                      {activeView === "presets" && (
                        <PanelErrorBoundary fallbackTitle="Text Presets Error" componentName="PanelPresets" projectId={logProjectId}>
                          <PanelPresets
                            onAddToTimeline={(preset) => {
                              const trackId = timeline.tracks[0]?.id ?? "v1";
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
                      {activeView === "sourceControl" && (
                        <PanelErrorBoundary fallbackTitle="Source Control Error" componentName="PanelSourceControl" projectId={logProjectId}>
                          <PanelSourceControl
                            projectId={logProjectId}
                            onClose={() => setIsPanelOpen(false)}
                            onSelectDiffFile={handleSelectDiffFile}
                          />
                        </PanelErrorBoundary>
                      )}
                      {activeView === "files" && (
                        <PanelErrorBoundary fallbackTitle="Files Error" componentName="PanelFiles" projectId={logProjectId}>
                          <PanelFiles
                            tracks={tracks}
                            clips={timelineClips}
                            media={media}
                            mediaMap={mediaMap}
                            selectedClipIds={selectedClipIds}
                            onClose={() => setIsPanelOpen(false)}
                            onSelectClips={handleSelectClips}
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
                          />
                        </PanelErrorBoundary>
                      )}
                    </ErrorBoundary>
                  </>
                )}
              </SidebarPanelWrapper>
              {/* Main preview area */}
              <div className="flex min-w-0 flex-1 flex-col bg-(--surface-0)">
                {/* Tab bar (only when a file is active or diff is selected) */}
                {(activeFilePath || selectedDiffPath) && (
                  <div className="flex h-9 shrink-0 items-center gap-0 border-b border-neutral-800 bg-(--surface-0)">
                    {activeFilePath && (
                      <button
                        type="button"
                        onClick={() => setEditorTab("code")}
                        className={`h-full px-4 text-[11px] font-medium transition-colors ${
                          editorTab === "code"
                            ? "border-b-2 border-(--accent-primary) text-(--text-primary)"
                            : "text-(--text-secondary) hover:text-(--text-primary)"
                        }`}
                      >
                        コード
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditorTab("preview")}
                      className={`h-full px-4 text-[11px] font-medium transition-colors ${
                        editorTab === "preview"
                          ? "border-b-2 border-(--accent-primary) text-(--text-primary)"
                          : "text-(--text-secondary) hover:text-(--text-primary)"
                      }`}
                    >
                      プレビュー
                    </button>
                    {selectedDiffPath && (
                      <button
                        type="button"
                        onClick={() => setEditorTab("diff")}
                        className={`h-full px-4 text-[11px] font-medium transition-colors ${
                          editorTab === "diff"
                            ? "border-b-2 border-(--accent-primary) text-(--text-primary)"
                            : "text-(--text-secondary) hover:text-(--text-primary)"
                        }`}
                      >
                        差分
                      </button>
                    )}
                  </div>
                )}

                {/* DiffEditor (shown when tab is "diff" and diff file is selected) */}
                {editorTab === "diff" && selectedDiffPath && (() => {
                  const change = diffResult?.changes.find(c => c.path === selectedDiffPath);
                  if (!change || change.isBinary)
                    return null;

                  const localFile = workspaceFiles.get(selectedDiffPath);
                  const remoteFile = remoteSnapshot?.get(selectedDiffPath);
                  const originalContent = remoteFile?.content ?? "";
                  const modifiedContent = localFile?.content ?? "";
                  const language = localFile?.language ?? remoteFile?.language ?? "plaintext";

                  return (
                    <PanelErrorBoundary fallbackTitle="Diff Editor Error" componentName="DiffEditor" projectId={logProjectId}>
                      <WorkspaceDiffEditor
                        filePath={selectedDiffPath}
                        originalContent={originalContent}
                        modifiedContent={modifiedContent}
                        language={language}
                        onClose={handleCloseDiffEditor}
                      />
                    </PanelErrorBoundary>
                  );
                })()}

                {/* Code Editor (shown when tab is "code" and file is active) */}
                {activeFilePath && editorTab === "code" && (
                  <PanelErrorBoundary fallbackTitle="Code Editor Error" componentName="CodeEditor" projectId={logProjectId}>
                    <CodeEditor />
                  </PanelErrorBoundary>
                )}

                {/* Preview Player (shown when tab is "preview" or no file/diff active) */}
                {(!activeFilePath || editorTab === "preview") && editorTab !== "diff" && (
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
                      selectedClipIds={selectedClipIds}
                      onSelectClips={handleSelectClips}
                      onClipUpdate={handleClipUpdate}
                    />
                  </PanelErrorBoundary>
                )}

                {/* Timeline / エラー 切り替えパネル */}
                {!isCinemaMode && (
                  <PanelErrorBoundary fallbackTitle="Timeline Error" componentName="Timeline" projectId={logProjectId}>
                    <div
                      className="relative flex shrink-0 flex-col border-t border-neutral-800"
                      style={{ height: timelineHeight }}
                    >
                      {/* Resize handle */}
                      <div
                        className="group absolute inset-x-0 top-0 z-20 h-1.5 cursor-n-resize transition-colors hover:bg-(--accent-primary)/40 focus:bg-(--accent-primary)/40 active:bg-(--accent-primary)/40"
                        onMouseDown={e => startTimelineResize(e.clientY)}
                      >
                        <div className="absolute inset-x-0 top-0 h-px group-hover:bg-(--accent-primary)/60 group-focus:bg-(--accent-primary)/60 group-active:bg-(--accent-primary)/60" />
                      </div>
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
                        onPlayPause={() => setIsPlaying(p => !p)}
                        onToggleLoop={() => setIsLooping(l => !l)}
                        onSeek={handleSeek}
                        onZoomChange={handleZoomChange}
                        onToolChange={setTool}
                        onSelectClips={handleSelectClips}
                        onClipUpdate={handleClipUpdate}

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
                        onZoomToFit={handleZoomToFit}
                        onOverwriteClips={handleOverwriteClips}
                        onDropFiles={handleDropFilesToTimeline}
                        onDropMedia={handleDropMediaToTimeline}
                        onDropTextPreset={(overlay, trackId, time) => {
                          timeline.handleAddTextClip(trackId, time, overlay);
                        }}
                        onOpenInspector={() => setRightPanelTab("inspector")}
                        activeTab={bottomPanelTab}
                        onTabChange={v => setBottomPanelTab(v)}
                        hasErrors={!!buildError?.trim()}
                      >
                        {bottomPanelTab === "errors" && (
                          <PanelErrors buildError={buildError} isBuilding={isBuilding} onStopBuild={stopBuild} />
                        )}
                      </Timeline>
                    </div>
                  </PanelErrorBoundary>
                )}
              </div>

              {/* Right: Chat + Inspector (tab-switched, resizable) */}
              <PanelErrorBoundary fallbackTitle="Right Panel Error" componentName="RightPanel" projectId={logProjectId}>
                <div
                  className="relative flex h-full shrink-0 flex-col"
                  style={{ width: chatPanelWidth }}
                >
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="右パネル幅を変更"
                    className="group absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize transition-colors hover:bg-(--accent-primary)/40 focus:bg-(--accent-primary)/40 active:bg-(--accent-primary)/40"
                    onMouseDown={e => startChatResize(e.clientX)}
                  >
                    <div className="absolute inset-y-0 left-0 w-px bg-(--border-default) group-hover:bg-(--accent-primary)/60 group-focus:bg-(--accent-primary)/60 group-active:bg-(--accent-primary)/60" />
                  </div>
                  {/* Tab bar — Timeline toolbar 統一スタイル */}
                  <div className="flex h-9 shrink-0 items-center gap-1 border-b border-(--border-default) bg-(--surface-0) px-2">
                    <button
                      type="button"
                      onClick={() => setRightPanelTab("chat")}
                      className={`inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors ${
                        rightPanelTab === "chat"
                          ? "bg-neutral-800 text-white"
                          : "text-(--text-tertiary) hover:bg-neutral-800/50 hover:text-(--text-secondary)"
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
                          ? "bg-neutral-800 text-white"
                          : "text-(--text-tertiary) hover:bg-neutral-800/50 hover:text-(--text-secondary)"
                      }`}
                    >
                      <Info className="size-3.5" aria-hidden />
                      詳細
                      {selectedClipIds.length > 0 && (
                        <span className="ml-0.5 inline-flex size-4 items-center justify-center rounded-full bg-(--accent-primary)/20 text-[10px] font-semibold text-(--accent-primary)">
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
            </div>
          </SidebarInset>
        </div>

        <StatusBar
          totalDuration={effectiveDuration}
          clipCount={timelineClips.length}
          trackCount={tracks.length}
          zoomLevel={zoomLevel}
          uploadingCount={media.filter(m => m.status === "uploading").length}
          isSaving={remoteSaveState === "saving"}
          isBuilding={isBuilding}
        />

        {/* Export dialog */}
        <ExportDialog
          open={isExportDialogOpen}
          onOpenChange={setIsExportDialogOpen}
          onStartExport={async () => {
            if (remoteSaveState !== "success" && remoteSaveState !== "idle") {
              await saveWorkspaceToServer();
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
              <Button variant="ghost" onClick={() => setRemoveMediaTarget(null)}>
                キャンセル
              </Button>
              <Button variant="destructive" onClick={confirmRemoveMedia}>
                削除
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={hasMultiTabConflict} onOpenChange={() => {}}>
          <DialogContent className="border-(--border-default) bg-(--surface-1) sm:max-w-[520px]">
            <DialogHeader>
              <DialogTitle>同一プロジェクトが別タブで編集中です</DialogTitle>
            </DialogHeader>
            <p className="py-2 text-sm text-(--text-secondary)">
              このタブは競合防止のためオートセーブを停止しています。このタブでの変更は保存されません。
              編集を保存したい場合は、別タブを閉じてからこのタブを再読み込みしてください。
            </p>
            <DialogFooter>
              <Button onClick={() => window.location.reload()}>
                再読み込み
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </SidebarProvider>
  );
};

export default Editor;
