"use client";

import type * as React from "react";
import type { Marker } from "../types";
import type { SidebarView } from "./editor-sidebar";

import { useCallback, useEffect, useRef, useState } from "react";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { UI_CONSTANTS } from "../constants";

import { useRafCallback } from "../hooks/use-debounced-callback";
import { useTimelineState } from "../hooks/use-timeline-state";
import { AddMarkerDialog } from "./add-marker-dialog";
import { EditorHeader } from "./editor-header";
import { EditorSidebar } from "./editor-sidebar";
import { ErrorBoundary } from "./error-boundary";
import { InspectorPanel } from "./inspector-panel";
import { PanelErrorBoundary } from "./panel-error-boundary";
import { PreviewPlayer } from "./preview-player";
import { ProjectLibrary } from "./project-library";
import { SettingsPanel } from "./settings-panel";
import { ShortcutsModal } from "./shortcuts-modal";
import { SidebarPanelWrapper } from "./sidebar-panel-wrapper";
import { StatusBar } from "./status-bar";
import { Timeline } from "./timeline";
import { TransitionsPanel } from "./transitions-panel";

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
  const [activeView, setActiveView] = useState<SidebarView>("library");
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

  // Markers state
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [showAddMarkerDialog, setShowAddMarkerDialog] = useState(false);

  const resizeRef = useRef<{ startY: number, startHeight: number } | null>(null);
  const sidebarResizeRef = useRef<{ startX: number, startWidth: number } | null>(null);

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

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (isResizingTimeline) {
        handleTimelineResize(e);
      }
      if (isResizingSidebar) {
        handleSidebarResize(e);
      }
    };
    const handleMouseUp = () => {
      setIsResizingTimeline(false);
      setIsResizingSidebar(false);
      resizeRef.current = null;
      sidebarResizeRef.current = null;
      document.body.style.cursor = "default";
    };

    if (isResizingTimeline || isResizingSidebar) {
      document.body.style.cursor = isResizingTimeline ? "ns-resize" : "ew-resize";
      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
        document.body.style.cursor = "default";
      };
    }
  }, [isResizingTimeline, isResizingSidebar, handleTimelineResize, handleSidebarResize]);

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

  // Project Name State
  const [projectName] = useState<string>("Untitled Project");

  return (
    <SidebarProvider defaultOpen={true}>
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
              onBack={() => {}}
              onUndo={timeline.undo}
              onRedo={timeline.redo}
              onShowShortcuts={() => setIsShortcutsOpen(true)}
              canUndo={timeline.history.length > 0}
              canRedo={timeline.future.length > 0}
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
                      {activeView === "library" && (
                        <PanelErrorBoundary fallbackTitle="Library Error">
                          <ProjectLibrary
                            media={timeline.media}
                            selectedId={timeline.selectedClipIds[0]}
                            onSelect={m => timeline.setSelectedClipIds([m.id])}
                            onAddToTimeline={timeline.handleAddToTimeline}
                            onImport={() => {}}
                            onRemove={timeline.handleRemoveMedia}
                            onClose={() => setIsPanelOpen(false)}
                          />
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
                      {activeView === "transitions" && (
                        <PanelErrorBoundary fallbackTitle="Transitions Error">
                          <TransitionsPanel
                            onClose={() => setIsPanelOpen(false)}
                            clips={timeline.timelineClips}
                            selectedClipIds={timeline.selectedClipIds}
                            onUpdateClip={timeline.handleClipUpdate}
                            onApplyTransition={() => { }}
                            selectedClipId={timeline.selectedClipIds[0] ?? null}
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

                    {/* Sidebar resize handle */}
                    <div
                      className="absolute inset-y-0 right-0 w-1 cursor-ew-resize transition-colors hover:bg-(--accent-hover)"
                      onMouseDown={(e) => {
                        setIsResizingSidebar(true);
                        sidebarResizeRef.current = { startX: e.clientX, startWidth: sidebarWidth };
                      }}
                    />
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
