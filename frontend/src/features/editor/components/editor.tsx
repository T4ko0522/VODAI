"use client";

import type * as React from "react";
import type { Marker, MediaItem } from "../types";
import type { BuildResult } from "../utils/workspace-bundler";
import type { ChatMessage } from "./editor-chat";

import type { SidebarView } from "./sidebar";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ASPECT_RATIOS, PLAYBACK_CONSTANTS, UI_CONSTANTS } from "../constants";
import { useRafCallback } from "../hooks/use-debounced-callback";
import { useTimelineState } from "../hooks/use-timeline-state";
import { useWorkspaceStore } from "../stores/workspace-store";
import { parseRemotionCodeToTimeline } from "../utils";
import { buildWorkspace } from "../utils/workspace-bundler";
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
  const [defaultDuration, setDefaultDuration] = useState(5);

  // Timeline composition state via useTimelineState hook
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
    handleRemoveMedia,
    handleSplitClip,
    handleDetachAudio,
    handleDeleteClip,
    handleRippleDeleteClip,
    handleDuplicateClip,
    handleOverwriteClips,
  } = timeline;

  // Remotion composition config
  const fps = PLAYBACK_CONSTANTS.DEFAULT_FPS;
  const aspectRatio = ASPECT_RATIOS[0]; // 16:9 default
  const compositionWidth = aspectRatio.width;
  const compositionHeight = aspectRatio.height;
  const effectiveDuration = Math.max(timelineDuration, defaultDuration);
  const durationInFrames = Math.max(1, Math.round(effectiveDuration * fps));

  // Simple playback state (no actual playback engine)
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(Math.max(0, Math.min(time, effectiveDuration)));
  }, [effectiveDuration]);

  // File import handler for PanelMedia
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

  // Workspace / Code Editor tab state
  const activeFilePath = useWorkspaceStore(s => s.activeFilePath);
  const workspaceFiles = useWorkspaceStore(s => s.files);
  const [editorTab, setEditorTab] = useState<"code" | "preview">("preview");
  const prevActiveFilePathRef = useRef(activeFilePath);
  const lastAppliedRemotionSignatureRef = useRef<string | null>(null);

  // Auto-switch tab when activeFilePath changes (without useEffect + setState)
  if (prevActiveFilePathRef.current !== activeFilePath) {
    prevActiveFilePathRef.current = activeFilePath;
    const nextTab = activeFilePath ? "code" : "preview";
    if (editorTab !== nextTab) {
      setEditorTab(nextTab);
    }
  }

  useEffect(() => {
    const fileCandidates: string[] = [];
    if (activeFilePath) {
      fileCandidates.push(activeFilePath);
    }
    fileCandidates.push("src/Composition.tsx");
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
      setCurrentTime(0);
      return;
    }
  }, [activeFilePath, fps, setMedia, setTimelineClips, setTracks, workspaceFiles]);

  // In-browser bundler: build workspace code into a live component
  const [userComponent, setUserComponent] = useState<React.ComponentType<Record<string, unknown>> | null>(null);
  const [buildError, setBuildError] = useState<string | null>(null);
  const cleanupRef = useRef<BuildResult["cleanup"] | null>(null);

  useEffect(() => {
    if (workspaceFiles.size === 0)
      return;
    const timeoutId = setTimeout(() => {
      cleanupRef.current?.();
      const result = buildWorkspace(workspaceFiles);
      cleanupRef.current = result.cleanup;
      if (result.Component) {
        setUserComponent(() => result.Component);
        setBuildError(null);
      }
      else {
        setBuildError(result.error);
        // Keep last successful component on error
      }
    }, 500);
    return () => clearTimeout(timeoutId);
  }, [workspaceFiles]);

  // UI State
  const [activeView, setActiveView] = useState<SidebarView>("media");
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const [playerZoom, setPlayerZoom] = useState(1);
  const [isCinemaMode, setIsCinemaMode] = useState(false);
  const [timelineHeight, setTimelineHeight] = useState<number>(UI_CONSTANTS.TIMELINE_DEFAULT_HEIGHT);
  const [isResizingTimeline, setIsResizingTimeline] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(UI_CONSTANTS.SIDEBAR_DEFAULT_WIDTH);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [isSafeGuidesVisible, setIsSafeGuidesVisible] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [selectedTextPresetId, setSelectedTextPresetId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatPanelWidth, setChatPanelWidth] = useState<number>(UI_CONSTANTS.CHAT_PANEL_DEFAULT_WIDTH);
  const [isResizingChat, setIsResizingChat] = useState(false);

  // Markers state
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [showAddMarkerDialog, setShowAddMarkerDialog] = useState(false);

  const resizeRef = useRef<{ startY: number, startHeight: number } | null>(null);
  const sidebarResizeRef = useRef<{ startX: number, startWidth: number } | null>(null);
  const chatResizeRef = useRef<{ startX: number, startWidth: number } | null>(null);

  const handleSendChatMessage = useCallback((content: string) => {
    setChatMessages(prev => [
      ...prev,
      { id: `user-${Date.now()}`, role: "user", content },
    ]);
    // TODO: ここで LLM API を呼び、応答を assistant として追加する
  }, []);

  const handleTimelineResize = useRafCallback((e: MouseEvent) => {
    if (resizeRef.current) {
      const deltaY = resizeRef.current.startY - e.clientY;
      const maxH = typeof window !== "undefined" ? window.innerHeight - 300 : UI_CONSTANTS.TIMELINE_MAX_HEIGHT;
      const newHeight = Math.max(
        UI_CONSTANTS.TIMELINE_MIN_HEIGHT,
        Math.min(maxH, resizeRef.current.startHeight + deltaY),
      );
      setTimelineHeight(newHeight);
    }
  });

  const handleSidebarResize = useRafCallback((e: MouseEvent) => {
    if (sidebarResizeRef.current) {
      const deltaX = e.clientX - sidebarResizeRef.current.startX;
      const proposedWidth = sidebarResizeRef.current.startWidth + deltaX;
      if (proposedWidth < 150) {
        setIsPanelOpen(false);
        setIsResizingSidebar(false);
      }
      else {
        const newWidth = Math.max(
          UI_CONSTANTS.SIDEBAR_MIN_WIDTH,
          Math.min(UI_CONSTANTS.SIDEBAR_MAX_WIDTH, proposedWidth),
        );
        setSidebarWidth(newWidth);
      }
    }
  });

  const handleChatResize = useRafCallback((e: MouseEvent) => {
    if (chatResizeRef.current) {
      const deltaX = chatResizeRef.current.startX - e.clientX;
      const proposedWidth = chatResizeRef.current.startWidth + deltaX;
      const newWidth = Math.max(
        UI_CONSTANTS.CHAT_PANEL_MIN_WIDTH,
        Math.min(UI_CONSTANTS.CHAT_PANEL_MAX_WIDTH, proposedWidth),
      );
      setChatPanelWidth(newWidth);
    }
  });

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizingTimeline) {
        handleTimelineResize(e);
      }
      if (isResizingSidebar) {
        handleSidebarResize(e);
      }
      if (isResizingChat) {
        handleChatResize(e);
      }
    };
    const handleMouseUp = () => {
      setIsResizingTimeline(false);
      setIsResizingSidebar(false);
      setIsResizingChat(false);
      resizeRef.current = null;
      sidebarResizeRef.current = null;
      chatResizeRef.current = null;
      document.body.style.cursor = "default";
    };

    if (isResizingTimeline || isResizingSidebar || isResizingChat) {
      document.body.style.cursor = isResizingTimeline ? "ns-resize" : "ew-resize";
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
        document.body.style.cursor = "default";
      };
    }
  }, [isResizingTimeline, isResizingSidebar, isResizingChat, handleTimelineResize, handleSidebarResize, handleChatResize]);

  const handleZoomToFit = useCallback(() => {
    setZoomLevel(40);
  }, [setZoomLevel]);

  // View change handler
  const handleViewChange = useCallback((view: SidebarView) => {
    setActiveView(view);
    setIsPanelOpen(true);
  }, []);

  const handleTogglePanel = useCallback(() => {
    setIsPanelOpen(p => !p);
  }, []);

  const handleAddMarker = useCallback((marker: Omit<Marker, "id">) => {
    const newMarker: Marker = {
      ...marker,
      id: `marker-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    };
    setMarkers(prev => [...prev, newMarker].sort((a, b) => a.time - b.time));
  }, []);

  const handleMarkerClick = useCallback(
    (marker: Marker) => {
      handleSeek(marker.time);
    },
    [handleSeek],
  );

  const handleMarkerDelete = useCallback((markerId: string) => {
    setMarkers(prev => prev.filter(m => m.id !== markerId));
  }, []);

  const handleMarkerUpdate = useCallback((markerId: string, changes: Partial<Marker>) => {
    setMarkers(prev =>
      prev.map(m => (m.id === markerId ? { ...m, ...changes } : m)).sort((a, b) => a.time - b.time),
    );
  }, []);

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
                onResizeStart={(e) => {
                  setIsResizingSidebar(true);
                  sidebarResizeRef.current = { startX: e.clientX, startWidth: sidebarWidth };
                }}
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
                            onRemove={handleRemoveMedia}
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
                        onMouseDown={(e) => {
                          setIsResizingTimeline(true);
                          resizeRef.current = { startY: e.clientY, startHeight: timelineHeight };
                        }}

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
                    onMouseDown={(e) => {
                      setIsResizingChat(true);
                      chatResizeRef.current = { startX: e.clientX, startWidth: chatPanelWidth };
                    }}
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
      </div>
    </SidebarProvider>
  );
};

export default Editor;
