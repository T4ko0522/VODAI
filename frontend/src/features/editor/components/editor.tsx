"use client";

import type * as React from "react";
import type { MediaItem } from "../types";

import { Download, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ASPECT_RATIOS, PLAYBACK_CONSTANTS } from "../constants";
import {
  useEditorPlayback,
  useEditorProjectId,
  useEditorResize,
  useEditorRuntime,
  useEditorTab,
  useEditorUiState,
  useTimelineState,
  useWorkspaceRemotionSync,
} from "../hooks";
import { useWorkspaceStore } from "../stores/workspace-store";
import { AddMarkerDialog } from "./add-marker-dialog";
import { EditorChat } from "./editor-chat";
import { ErrorBoundary } from "./error-boundary";
import { EditorHeader } from "./header";
import { InspectorPanel } from "./inspector-panel";
import { PanelErrorBoundary } from "./panel-error-boundary";
import { PanelExplorer } from "./panel-explorer";
import { PanelMedia } from "./panel-media";
import { PanelHeader } from "./panel-primitives";
import { PanelText } from "./panel-text";
import { PreviewPlayer } from "./preview-player";
import { SettingsPanel } from "./settings-panel";
import { ShortcutsModal } from "./shortcuts-modal";
import { EditorSidebar } from "./sidebar";
import { SidebarPanelWrapper } from "./sidebar-panel-wrapper";
import { StatusBar } from "./status-bar";
import { Timeline } from "./timeline";

const CodeEditor = dynamic(
  () => import("./code-editor").then(m => ({ default: m.CodeEditor })),
  { ssr: false },
);

export const Editor: React.FC = () => {
  const projectId = useEditorProjectId();
  const hydrateWorkspace = useWorkspaceStore(s => s.hydrateWorkspace);

  useEffect(() => {
    void hydrateWorkspace(projectId ?? "__scratch__");
  }, [projectId, hydrateWorkspace]);

  const [defaultDuration, setDefaultDuration] = useState(5);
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
    setZoomLevel,
    tool,
    setTool,
    history,
    future,
    undo,
    redo,
    handleClipUpdate,
    handleTrackUpdate,
    handleSelectClips,
    handleZoomChange,
    handleAddToTimeline,
    isMediaUsedInTimeline,
    handleRemoveMedia,
    handleSplitClip,
    handleDetachAudio,
    handleDeleteClip,
    handleRippleDeleteClip,
    handleDuplicateClip,
    handleOverwriteClips,
  } = timeline;

  const activeFilePath = useWorkspaceStore(s => s.activeFilePath);
  const workspaceFiles = useWorkspaceStore(s => s.files);
  const { editorTab, setEditorTab } = useEditorTab(activeFilePath);
  const fps = PLAYBACK_CONSTANTS.DEFAULT_FPS;
  const effectiveDuration = Math.max(timelineDuration, defaultDuration);
  const { currentTime, isPlaying, setCurrentTime, setIsPlaying, handleSeek } = useEditorPlayback(effectiveDuration);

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
    chatMessages,
    markers,
    showAddMarkerDialog,
    setShowAddMarkerDialog,
    handleViewChange,
    handleTogglePanel,
    handleSendChatMessage,
    handleAddMarker,
    handleMarkerClick,
    handleMarkerDelete,
    handleMarkerUpdate,
  } = useEditorUiState({ onSeek: handleSeek });
  const { timelineHeight, sidebarWidth, chatPanelWidth, startTimelineResize, startSidebarResize, startChatResize } = useEditorResize({ setIsPanelOpen });
  const { userComponent, buildError, isInstalling, collectedStyles, tailwindConfig, handleInstallDeps } = useEditorRuntime(workspaceFiles);

  const aspectRatio = ASPECT_RATIOS[0];
  const compositionWidth = aspectRatio.width;
  const compositionHeight = aspectRatio.height;
  const durationInFrames = Math.max(1, Math.round(effectiveDuration * fps));
  const resetCurrentTime = useCallback(() => {
    setCurrentTime(0);
  }, [setCurrentTime]);

  useWorkspaceRemotionSync({
    activeFilePath,
    workspaceFiles,
    fps,
    setMedia,
    setTracks,
    setTimelineClips,
    resetCurrentTime,
  });

  const handleImportFile = useCallback((file: File) => {
    const url = URL.createObjectURL(file);
    const type: MediaItem["type"] = file.type.startsWith("video/")
      ? "video"
      : file.type.startsWith("audio/")
        ? "audio"
        : "image";

    if (type === "video" || type === "audio") {
      const el = document.createElement(type);
      el.src = url;
      el.onloadedmetadata = () => {
        const newItem: MediaItem = {
          id: `media-${Date.now()}`,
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
      };
    }
    else {
      const newItem: MediaItem = {
        id: `media-${Date.now()}`,
        url,
        prompt: file.name,
        duration: 5,
        aspectRatio: "16:9",
        status: "ready",
        type: "image",
      };
      setMedia(prev => [...prev, newItem]);
    }
  }, [setMedia]);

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
          />

          {/* Main Content Area */}
          <SidebarInset className="flex max-h-[calc(100vh-28px)] min-h-[calc(100vh-28px)] min-w-0 flex-1 flex-col">
            <EditorHeader
              onShowShortcuts={() => setIsShortcutsOpen(true)}
              isPanelOpen={isPanelOpen}
              onTogglePanel={() => setIsPanelOpen(p => !p)}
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
                    <ErrorBoundary>
                      {activeView === "media" && (
                        <PanelErrorBoundary fallbackTitle="Media Error">
                          <PanelMedia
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
                        <PanelErrorBoundary fallbackTitle="Text Error">
                          <PanelText
                            selectedId={selectedTextPresetId}
                            onSelect={p => setSelectedTextPresetId(p.id)}
                            onAddToTimeline={(preset) => {
                              const trackId = timeline.getOrCreateTextTrackId();
                              timeline.handleAddTextClip(trackId, 0, preset.overlay);
                            }}
                          />
                        </PanelErrorBoundary>
                      )}
                      {activeView === "audio" && (
                        <PanelErrorBoundary fallbackTitle="Audio Error">
                          <div className="flex h-full flex-col">
                            <PanelHeader title="オーディオ" onClose={() => setIsPanelOpen(false)} />
                            <div className="flex flex-1 items-center justify-center p-4 text-(--text-muted)">
                              準備中
                            </div>
                          </div>
                        </PanelErrorBoundary>
                      )}
                      {activeView === "favorites" && (
                        <PanelErrorBoundary fallbackTitle="Favorites Error">
                          <div className="flex h-full flex-col">
                            <PanelHeader title="お気に入り" onClose={() => setIsPanelOpen(false)} />
                            <div className="flex flex-1 items-center justify-center p-4 text-(--text-muted)">
                              準備中
                            </div>
                          </div>
                        </PanelErrorBoundary>
                      )}
                      {activeView === "explorer" && (
                        <PanelErrorBoundary fallbackTitle="Explorer Error">
                          <PanelExplorer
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
                      {activeView === "settings" && (
                        <PanelErrorBoundary fallbackTitle="Settings Error">
                          <SettingsPanel
                            onClose={() => setIsPanelOpen(false)}
                            defaultDuration={defaultDuration}
                            onDurationChange={setDefaultDuration}
                          />
                        </PanelErrorBoundary>
                      )}
                      {activeView === "inspector" && (
                        <PanelErrorBoundary fallbackTitle="Inspector Error">
                          <InspectorPanel
                            selectedClipId={selectedClipIds[0] ?? null}
                            clips={timelineClips}
                            mediaMap={mediaMap}
                            onUpdateClip={handleClipUpdate}
                            onClose={() => setIsPanelOpen(false)}
                            tracks={tracks}
                            onDeleteClip={(id: string) => handleDeleteClip([id])}
                            onDuplicateClip={(id: string) => handleDuplicateClip([id])}
                            onSplitClip={handleSplitClip}
                          />
                        </PanelErrorBoundary>
                      )}
                    </ErrorBoundary>
                  </>
                )}
              </SidebarPanelWrapper>
              {/* Main preview area */}
              <div className="flex min-w-0 flex-1 flex-col bg-(--surface-0)">
                {/* Tab bar (only when a file is active) */}
                {activeFilePath && (
                  <div className="flex h-9 shrink-0 items-center gap-0 border-b border-neutral-800 bg-(--surface-0)">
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
                    <div className="ml-auto flex items-center pr-2">
                      <button
                        type="button"
                        onClick={handleInstallDeps}
                        disabled={isInstalling}
                        className="flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-[11px] font-medium text-(--text-secondary) transition-colors hover:bg-neutral-800 hover:text-(--text-primary) disabled:opacity-50"
                      >
                        {isInstalling
                          ? <Loader2 className="size-3.5 animate-spin" />
                          : <Download className="size-3.5" />}
                        {isInstalling ? "Installing..." : "Install"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Code Editor (shown when tab is "code" and file is active) */}
                {activeFilePath && editorTab === "code" && (
                  <PanelErrorBoundary fallbackTitle="Code Editor Error">
                    <CodeEditor />
                  </PanelErrorBoundary>
                )}

                {/* Preview Player (shown when tab is "preview" or no file active) */}
                {(!activeFilePath || editorTab === "preview") && (
                  <PanelErrorBoundary fallbackTitle="Preview Error">
                    <PreviewPlayer
                      isPlaying={isPlaying}
                      currentTime={currentTime}
                      onTogglePlay={() => setIsPlaying(p => !p)}
                      playerZoom={playerZoom}
                      onToggleCinemaMode={() => setIsCinemaMode(p => !p)}
                      isSafeGuidesVisible={isSafeGuidesVisible}
                      onToggleSafeGuides={() => setIsSafeGuidesVisible(p => !p)}
                      timelineClips={timelineClips}
                      tracks={tracks}
                      mediaMap={mediaMap}
                      onTimeChange={setCurrentTime}
                      onPlayStateChange={setIsPlaying}
                      onPlay={() => setIsPlaying(true)}
                      onZoomReset={() => setPlayerZoom(1)}
                      compositionWidth={compositionWidth}
                      compositionHeight={compositionHeight}
                      fps={fps}
                      durationInFrames={durationInFrames}
                      userComponent={userComponent}
                      buildError={buildError}
                      collectedStyles={collectedStyles}
                      tailwindConfig={tailwindConfig}
                    />
                  </PanelErrorBoundary>
                )}

                {/* Timeline */}
                {!isCinemaMode && (
                  <PanelErrorBoundary fallbackTitle="Timeline Error">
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
                        onTrackUpdate={handleTrackUpdate}
                        onSplitClip={handleSplitClip}
                        onDeleteClip={handleDeleteClip}
                        onRippleDeleteClip={handleRippleDeleteClip}
                        onDuplicateClip={handleDuplicateClip}
                        onDragStart={() => {}}
                        onDetachAudio={handleDetachAudio}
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
                        onZoomToFit={handleZoomToFit}
                        onOverwriteClips={handleOverwriteClips}
                      />
                    </div>
                  </PanelErrorBoundary>
                )}
              </div>

              {/* Right: LLM Chat (resizable) */}
              <PanelErrorBoundary fallbackTitle="Chat Error">
                <div
                  className="relative flex h-full shrink-0 flex-col"
                  style={{ width: chatPanelWidth }}
                >
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="チャットパネル幅を変更"
                    className="group absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize transition-colors hover:bg-(--accent-primary)/40 focus:bg-(--accent-primary)/40 active:bg-(--accent-primary)/40"
                    onMouseDown={e => startChatResize(e.clientX)}
                  >
                    <div className="absolute inset-y-0 left-0 w-px bg-(--border-default) group-hover:bg-(--accent-primary)/60 group-focus:bg-(--accent-primary)/60 group-active:bg-(--accent-primary)/60" />
                  </div>
                  <EditorChat
                    messages={chatMessages}
                    onSendMessage={handleSendChatMessage}
                  />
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
      </div>
    </SidebarProvider>
  );
};

export default Editor;
