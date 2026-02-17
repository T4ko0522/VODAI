"use client";

import type * as React from "react";
import type { Marker } from "../types";
import type { ChatMessage } from "./editor-chat";
import type { SidebarView } from "./sidebar";

import { skipToken } from "@reduxjs/toolkit/query";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useGetProjectQuery } from "@/features/projects/projectsApi";
import { UI_CONSTANTS } from "../constants";

import { useRafCallback } from "../hooks/use-debounced-callback";
import { useTimelineState } from "../hooks/use-timeline-state";
import { AddMarkerDialog } from "./add-marker-dialog";
import { EditorChat } from "./editor-chat";
import { ErrorBoundary } from "./error-boundary";
import { EditorHeader } from "./header";
import { InspectorPanel } from "./inspector-panel";
import { PanelErrorBoundary } from "./panel-error-boundary";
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

export const Editor: React.FC = () => {
  const timeline = useTimelineState({});
  const [defaultDuration, setDefaultDuration] = useState(5);

  // Simple playback state (no actual playback engine)
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const handleSeek = useCallback((time: number) => {
    setCurrentTime(Math.max(0, Math.min(time, timeline.timelineDuration)));
  }, [timeline.timelineDuration]);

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

  // Dummy refs for preview player (no actual video elements)
  const videoRefA = useRef<HTMLVideoElement>(null);
  const videoRefB = useRef<HTMLVideoElement>(null);
  const whiteOverlayRef = useRef<HTMLDivElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);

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
    const { timelineClips: clips, setZoomLevel } = timeline;
    if (clips.length === 0)
      return;
    const maxEnd = Math.max(...clips.map(c => c.start + c.duration));
    if (maxEnd <= 0)
      return;
    const containerWidth = 800;
    const newZoom = Math.max(10, Math.min(200, (containerWidth - 100) / maxEnd));
    setZoomLevel(newZoom);
  }, [timeline]);

  // View change handler
  const handleViewChange = useCallback((view: SidebarView) => {
    setActiveView(view);
    setIsPanelOpen(true);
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

  const params = useParams();
  const projectId = typeof params?.projectId === "string" ? params.projectId : undefined;
  const { data } = useGetProjectQuery(projectId ?? skipToken);
  const projectName = data?.project?.title ?? "Untitled Project";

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
            onTogglePanel={() => setIsPanelOpen(!isPanelOpen)}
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
                            media={timeline.media}
                            selectedId={timeline.selectedClipIds[0]}
                            onSelect={m => timeline.setSelectedClipIds([m.id])}
                            onAddToTimeline={timeline.handleAddToTimeline}
                            onImport={() => {}}
                            onRemove={timeline.handleRemoveMedia}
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
                              timeline.handleAddTextClip(trackId, currentTime, preset.overlay);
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
                      {activeView === "settings" && (
                        <PanelErrorBoundary fallbackTitle="Settings Error">
                          <SettingsPanel
                            onClose={() => setIsPanelOpen(false)}
                            onClearTimeline={() => timeline.setTimelineClips([])}
                            onClearLibrary={() => timeline.setMedia([])}
                            onClearAll={() => {
                              timeline.setTimelineClips([]);
                              timeline.setMedia([]);
                              setCurrentTime(0);
                              setIsPlaying(false);
                            }}
                            defaultDuration={defaultDuration}
                            onDurationChange={setDefaultDuration}
                          />
                        </PanelErrorBoundary>
                      )}
                      {activeView === "inspector" && (
                        <PanelErrorBoundary fallbackTitle="Inspector Error">
                          <InspectorPanel
                            selectedClipId={timeline.selectedClipIds[0] ?? null}
                            clips={timeline.timelineClips}
                            mediaMap={timeline.mediaMap}
                            onUpdateClip={timeline.handleClipUpdate}
                            onClose={() => setIsPanelOpen(false)}
                            tracks={timeline.tracks}
                            onDeleteClip={id => timeline.handleDeleteClip([id])}
                            onDuplicateClip={id => timeline.handleDuplicateClip([id])}
                            onSplitClip={timeline.handleSplitClip}
                          />
                        </PanelErrorBoundary>
                      )}
                    </ErrorBoundary>
                  </>
                )}
              </SidebarPanelWrapper>
              {/* Main preview area */}
              <div className="flex min-w-0 flex-1 flex-col bg-(--surface-0)">
                {/* Preview Player */}
                <PanelErrorBoundary fallbackTitle="Preview Error">
                  <PreviewPlayer
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    duration={timeline.timelineDuration}
                    onSeek={handleSeek}
                    onTogglePlay={() => setIsPlaying(p => !p)}
                    videoRefA={videoRefA}
                    videoRefB={videoRefB}
                    whiteOverlayRef={whiteOverlayRef}
                    previewVideoRef={previewVideoRef}
                    playerZoom={playerZoom}
                    onZoomChange={setPlayerZoom}
                    isCinemaMode={isCinemaMode}
                    onToggleCinemaMode={() => setIsCinemaMode(p => !p)}
                    isSafeGuidesVisible={isSafeGuidesVisible}
                    onToggleSafeGuides={() => setIsSafeGuidesVisible(p => !p)}
                    timelineClips={timeline.timelineClips}
                    mediaMap={timeline.mediaMap}
                    onPlay={() => setIsPlaying(true)}
                    onZoomReset={() => setPlayerZoom(1)}
                    activeClip={timeline.timelineClips.find(
                      c =>
                        c.trackId.startsWith("video")
                        && currentTime >= c.start
                        && currentTime < c.start + c.duration,
                    )}
                    textClips={timeline.timelineClips.filter((c) => {
                      const track = timeline.tracks.find(t => t.id === c.trackId);
                      return track?.type === "text" && c.textOverlay;
                    })}
                  />
                </PanelErrorBoundary>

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
                        tracks={timeline.tracks}
                        clips={timeline.timelineClips}
                        mediaMap={timeline.mediaMap}
                        currentTime={currentTime}
                        duration={timeline.timelineDuration}
                        zoomLevel={timeline.zoomLevel}
                        selectedClipIds={timeline.selectedClipIds}
                        tool={timeline.tool}
                        isPlaying={isPlaying}
                        isLooping={isLooping}
                        onPlayPause={() => setIsPlaying(p => !p)}
                        onToggleLoop={() => setIsLooping(l => !l)}
                        onSeek={handleSeek}
                        onZoomChange={timeline.setZoomLevel}
                        onToolChange={timeline.setTool}
                        onSelectClips={timeline.handleSelectClips}
                        onClipUpdate={timeline.handleClipUpdate}
                        onTrackUpdate={timeline.handleTrackUpdate}
                        onSplitClip={timeline.handleSplitClip}
                        onDeleteClip={timeline.handleDeleteClip}
                        onRippleDeleteClip={timeline.handleRippleDeleteClip}
                        onDuplicateClip={timeline.handleDuplicateClip}
                        onDragStart={timeline.pushToHistory}
                        onDetachAudio={timeline.handleDetachAudio}
                        historyCount={timeline.history.length}
                        futureCount={timeline.future.length}
                        onUndo={timeline.undo}
                        onRedo={timeline.redo}
                        onShowShortcuts={() => setIsShortcutsOpen(true)}
                        markers={markers}
                        onAddMarker={() => setShowAddMarkerDialog(true)}
                        onMarkerClick={handleMarkerClick}
                        onMarkerDelete={handleMarkerDelete}
                        onMarkerUpdate={handleMarkerUpdate}
                        onZoomToFit={handleZoomToFit}
                        onOverwriteClips={timeline.handleOverwriteClips}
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
          projectName={projectName}
          totalDuration={timeline.timelineDuration}
          clipCount={timeline.timelineClips.length}
          trackCount={timeline.tracks.length}
          zoomLevel={timeline.zoomLevel}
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
