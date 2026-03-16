"use client";

import type * as React from "react";
import type { Marker, MediaItem, TimelineClip, Track } from "../../../types";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { FilmIcon } from "../../../shared/components/icons";
import { useTimelineDrag } from "../hooks/use-timeline-drag";
import { useTimelineSelection } from "../hooks/use-timeline-selection";
import { useTimelineSnap } from "../hooks/use-timeline-snap";
import { useScrollPosition } from "../hooks/use-virtualized-clips";
import { TimelineClipItem } from "./timeline-clip";
import { TimelineContextMenu } from "./timeline-context-menu";
import { TimelineMarkers } from "./timeline-markers";
import { TimelineToolbar } from "./timeline-toolbar";
import { TimelineTrackHeaders } from "./timeline-track-headers";

type TimelineProps = {
  tracks: Track[]
  clips: TimelineClip[]
  mediaMap: Record<string, MediaItem>
  currentTime: number
  duration: number
  zoomLevel: number
  selectedClipIds: string[]
  className?: string
  style?: React.CSSProperties
  tool: "select" | "razor"
  isPlaying: boolean
  isLooping: boolean
  onPlayPause: () => void
  onToggleLoop: () => void
  onSeek: (time: number) => void
  onSelectClips: (clipIds: string[]) => void
  onZoomChange: (zoom: number) => void
  onClipUpdate: (clipId: string, changes: Partial<TimelineClip>) => void
  onTrackUpdate: (trackId: string, changes: Partial<Track>) => void
  onSplitClip: (clipId: string, splitTime: number) => void
  onDetachAudio: (clipId: string) => void
  onDeleteClip: (clipIds: string[]) => void
  onRippleDeleteClip: (clipIds: string[]) => void
  onDuplicateClip: (clipIds: string[]) => void
  onToolChange: (tool: "select" | "razor") => void
  onDragStart: () => void
  onAddTrack?: () => string
  onReorderTracks?: (trackIds: string[]) => void
  onAddTextClip?: (trackId: string, start: number) => void
  isRendering?: boolean
  renderProgress?: number
  renderedPreviewUrl?: string | null
  isPreviewStale?: boolean
  onRenderPreview?: () => void
  onCancelRender?: () => void
  isPreviewPlayback?: boolean
  onTogglePreviewPlayback?: () => void
  onExportAudio?: (clipIds: string[]) => void
  frameRate?: number
  historyCount?: number
  futureCount?: number
  onUndo?: () => void
  onRedo?: () => void
  onShowShortcuts?: () => void
  markers?: Marker[]
  onAddMarker?: () => void
  onMarkerClick?: (marker: Marker) => void
  onMarkerDelete?: (markerId: string) => void
  onMarkerUpdate?: (markerId: string, changes: Partial<Marker>) => void
  onZoomToFit?: () => void
  onOverwriteClips?: (movedClipIds: string[]) => void
  onDropFiles?: (files: File[], trackId: string, time: number) => void
  onDropMedia?: (mediaId: string, trackId: string, time: number) => void
  onDropTextPreset?: (overlay: Record<string, unknown>, trackId: string, time: number) => void
};

export const Timeline = memo(({
  tracks,
  clips,
  mediaMap,
  currentTime,
  duration,
  zoomLevel,
  selectedClipIds = [],
  className,
  style,
  tool,
  isPlaying,
  isLooping,
  onPlayPause,
  onToggleLoop,
  onSeek,
  onSelectClips,
  onZoomChange,
  onClipUpdate,
  onTrackUpdate,
  onSplitClip,
  onDetachAudio,
  onDeleteClip,
  onRippleDeleteClip,
  onDuplicateClip,
  onToolChange,
  onDragStart,
  onAddTrack,
  onReorderTracks,
  onAddTextClip: _onAddTextClip,
  isRendering = false,
  renderProgress = 0,
  renderedPreviewUrl = null,
  isPreviewStale = false,
  onRenderPreview,
  onCancelRender,
  isPreviewPlayback = false,
  onTogglePreviewPlayback,
  onExportAudio,
  frameRate = 30,
  historyCount = 0,
  futureCount = 0,
  onUndo,
  onRedo,
  onShowShortcuts,
  markers = [],
  onAddMarker,
  onMarkerClick,
  onMarkerDelete,
  onMarkerUpdate,
  onZoomToFit,
  onOverwriteClips,
  onDropFiles,
  onDropMedia,
  onDropTextPreset,
}: TimelineProps) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const headerContainerRef = useRef<HTMLDivElement>(null);

  const [isDraggingPlayhead, setIsDraggingPlayhead] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ x: number, y: number, clipId: string } | null>(null);

  const { scrollLeft, viewportWidth } = useScrollPosition(scrollContainerRef);

  // Auto-scroll to follow playhead during playback
  useEffect(() => {
    if (!isPlaying)
      return;
    const container = scrollContainerRef.current;
    if (!container)
      return;

    const playheadX = currentTime * zoomLevel;
    const margin = viewportWidth * 0.15; // keep 15% margin from edge
    const left = container.scrollLeft;
    const right = left + viewportWidth;

    if (playheadX > right - margin) {
      container.scrollLeft = playheadX - viewportWidth + margin;
    }
    else if (playheadX < left + margin) {
      container.scrollLeft = Math.max(0, playheadX - margin);
    }
  }, [currentTime, isPlaying, zoomLevel, viewportWidth]);

  const visibleClipsByTrack = useMemo(() => {
    const buffer = 200;
    const startTime = Math.max(0, (scrollLeft - buffer) / zoomLevel);
    const endTime = (scrollLeft + viewportWidth + buffer) / zoomLevel;

    const result: Record<string, TimelineClip[]> = {};
    for (const track of tracks) {
      result[track.id] = clips.filter((clip) => {
        if (clip.trackId !== track.id)
          return false;
        const clipEnd = clip.start + clip.duration;
        return clipEnd >= startTime && clip.start <= endTime;
      });
    }
    return result;
  }, [clips, tracks, scrollLeft, viewportWidth, zoomLevel]);

  const totalWidth = useMemo(() => {
    if (clips.length === 0)
      return 2000;
    const maxEnd = Math.max(...clips.map(c => c.start + c.duration));
    return Math.max(maxEnd * zoomLevel + 500, 2000);
  }, [clips, zoomLevel]);

  const {
    snapConfig,
    showSnapMenu,
    setShowSnapMenu,
    getSnapTime,
    toggleSnapEnabled,
    toggleSnapOption,
    setGridInterval,
  } = useTimelineSnap({
    clips,
    currentTime,
    zoomLevel,
    isDraggingPlayhead,
  });

  const { dragState, snapIndicator, handleMouseDownClip, handleDragMove, handleDragEnd } = useTimelineDrag({
    clips,
    tracks,
    selectedClipIds,
    zoomLevel,
    tool,
    snapEnabled: snapConfig.enabled,
    getSnapTime,
    onClipUpdate,
    onSelectClips,
    onSplitClip,
    onDragStart,
    onOverwriteClips: onOverwriteClips || (() => {}),
    scrollContainerRef,
  });

  const { isSelecting, selectionBox, handleMouseDownBackground, handleSelectionMove, handleSelectionEnd }
    = useTimelineSelection({
      clips,
      tracks,
      zoomLevel,
      tool,
      onSelectClips,
      onToolChange,
      scrollContainerRef,
    });

  useEffect(() => {
    if (dragState.mode !== "none") {
      const handleMouseMove = (e: MouseEvent) => {
        handleDragMove(e);
      };
      const handleMouseUp = () => {
        handleDragEnd();
      };

      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);

      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [dragState.mode, handleDragMove, handleDragEnd]);

  useEffect(() => {
    if (isDraggingPlayhead) {
      const handleMouseMove = (e: MouseEvent) => {
        if (!scrollContainerRef.current)
          return;
        const rect = scrollContainerRef.current.getBoundingClientRect();
        const scrollLeft = scrollContainerRef.current.scrollLeft;
        const x = e.clientX - rect.left + scrollLeft;
        const newTime = Math.max(0, Math.min(duration, x / zoomLevel));
        onSeek(newTime);
      };
      const handleMouseUp = () => {
        setIsDraggingPlayhead(false);
      };

      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);

      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [isDraggingPlayhead, duration, zoomLevel, onSeek]);

  useEffect(() => {
    if (isSelecting) {
      const handleMouseMove = (e: MouseEvent) => {
        handleSelectionMove(e);
      };
      const handleMouseUp = () => {
        handleSelectionEnd();
      };

      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);

      return () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
      };
    }
  }, [isSelecting, handleSelectionMove, handleSelectionEnd]);

  useEffect(() => {
    if (contextMenu) {
      const handleClickOutside = (_e: MouseEvent) => { // FIXME: unused
        setContextMenu(null);
      };
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setContextMenu(null);
        }
      };

      // Use setTimeout to avoid the menu closing immediately from the same click
      const timer = setTimeout(() => {
        window.addEventListener("click", handleClickOutside);
        window.addEventListener("contextmenu", handleClickOutside);
      }, 0);
      window.addEventListener("keydown", handleKeyDown);

      return () => {
        clearTimeout(timer);
        window.removeEventListener("click", handleClickOutside);
        window.removeEventListener("contextmenu", handleClickOutside);
        window.removeEventListener("keydown", handleKeyDown);
      };
    }
  }, [contextMenu]);

  const hasNoClips = clips.length === 0;

  return (
    <div
      className={`${className || ""} relative z-10 flex shrink-0 flex-col overflow-hidden bg-neutral-950 transition-none select-none`}
      style={style || { height: 320 }}
      role="region"
      aria-label="Video timeline"
      aria-description="Multi-track timeline for video, audio, and text editing"
    >
      {/* Toolbar */}
      <TimelineToolbar
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        isLooping={isLooping}
        tool={tool}
        zoomLevel={zoomLevel}
        selectedClipCount={selectedClipIds.length}
        snapConfig={snapConfig}
        showSnapMenu={showSnapMenu}
        isRendering={isRendering}
        renderProgress={renderProgress}
        renderedPreviewUrl={renderedPreviewUrl}
        isPreviewStale={isPreviewStale}
        isPreviewPlayback={isPreviewPlayback}
        frameRate={frameRate}
        historyCount={historyCount}
        futureCount={futureCount}
        onUndo={onUndo}
        onRedo={onRedo}
        onShowShortcuts={onShowShortcuts}
        onPlayPause={onPlayPause}
        onSeek={onSeek}
        onToggleLoop={onToggleLoop}
        onToolChange={onToolChange}
        onSplitAtPlayhead={() => {
          if (selectedClipIds.length > 0) {
            selectedClipIds.forEach((id) => {
              const clip = clips.find(c => c.id === id);
              if (clip && currentTime > clip.start && currentTime < clip.start + clip.duration) {
                onSplitClip(id, currentTime);
              }
            });
          }
        }}
        onZoomChange={onZoomChange}
        onToggleSnap={toggleSnapEnabled}
        onToggleSnapOption={toggleSnapOption}
        onSetGridInterval={setGridInterval}
        onSetShowSnapMenu={setShowSnapMenu}
        onRenderPreview={onRenderPreview}
        onCancelRender={onCancelRender}
        onTogglePreviewPlayback={onTogglePreviewPlayback}
        onAddMarker={onAddMarker}
        onZoomToFit={onZoomToFit}
      />

      <div
        className={`relative flex flex-1 overflow-hidden ${tool === "razor" ? "cursor-crosshair" : ""}`}
        id="timeline-wrapper"
      >
        {/* Track Headers */}
        <div
          ref={headerContainerRef}
          className="z-20 flex w-36 shrink-0 flex-col overflow-y-auto border-r border-neutral-800 bg-neutral-950 shadow-[4px_0_12px_-4px_rgba(0,0,0,0.6)] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <TimelineTrackHeaders
            tracks={tracks}
            hasClips={!hasNoClips}
            onTrackUpdate={onTrackUpdate}
            onAddTrack={onAddTrack}
            onReorderTracks={onReorderTracks}
          />
        </div>

        {/* Scrollable Timeline */}
        <div
          ref={scrollContainerRef}
          onScroll={() => {
            if (headerContainerRef.current && scrollContainerRef.current) {
              headerContainerRef.current.scrollTop = scrollContainerRef.current.scrollTop;
            }
          }}
          className={`relative flex-1 overflow-x-auto overflow-y-auto bg-neutral-950 transition-[outline] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${isDraggingFile ? "outline-2 -outline-offset-2 outline-blue-500/60 outline-dashed" : ""}`}
          onMouseDown={(e) => {
            const target = e.target as HTMLElement;
            if (!target.closest("[data-clip]")) {
              handleMouseDownBackground(e);
            }
          }}
          onDragOver={(e) => {
            const hasFiles = e.dataTransfer.types.includes("Files");
            const hasMedia = e.dataTransfer.types.includes("application/vnd.vodai.media-id");
            const hasTextPreset = e.dataTransfer.types.includes("application/vnd.vodai.text-preset");
            const hasTextFont = e.dataTransfer.types.includes("application/vnd.vodai.text-font");
            if ((!onDropFiles || !hasFiles) && (!onDropMedia || !hasMedia) && (!onDropTextPreset || (!hasTextPreset && !hasTextFont)))
              return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            setIsDraggingFile(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDraggingFile(false);
            }
          }}
          onDrop={(e) => {
            setIsDraggingFile(false);

            const rect = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - rect.left + (scrollContainerRef.current?.scrollLeft ?? 0);
            const y = e.clientY - rect.top + (scrollContainerRef.current?.scrollTop ?? 0);
            const time = Math.max(0, x / zoomLevel);
            const trackIndex = Math.floor(y / 80);

            let trackId: string;
            if (trackIndex < tracks.length) {
              trackId = tracks[Math.max(0, trackIndex)]?.id ?? tracks[0]?.id ?? "v1";
            }
            else if (onAddTrack) {
              // Drop on empty track row — auto-create tracks up to the target
              let newId = "";
              const needed = trackIndex - tracks.length + 1;
              for (let i = 0; i < needed; i++) {
                newId = onAddTrack();
              }
              trackId = newId;
            }
            else {
              trackId = tracks[tracks.length - 1]?.id ?? "v1";
            }

            // Handle text preset drop
            const textPresetData = e.dataTransfer.getData("application/vnd.vodai.text-preset");
            if (textPresetData && onDropTextPreset) {
              e.preventDefault();
              try {
                onDropTextPreset(JSON.parse(textPresetData) as Record<string, unknown>, trackId, time);
              }
              catch { /* invalid JSON */ }
              return;
            }

            // Handle text font drop (create text with that font)
            const textFontData = e.dataTransfer.getData("application/vnd.vodai.text-font");
            if (textFontData && onDropTextPreset) {
              e.preventDefault();
              try {
                onDropTextPreset(JSON.parse(textFontData) as Record<string, unknown>, trackId, time);
              }
              catch { /* invalid JSON */ }
              return;
            }

            // Handle media item drop from panel
            const mediaId = e.dataTransfer.getData("application/vnd.vodai.media-id");
            if (mediaId && onDropMedia) {
              e.preventDefault();
              onDropMedia(mediaId, trackId, time);
              return;
            }

            // Handle file drop from OS
            if (!onDropFiles)
              return;
            const files = Array.from(e.dataTransfer.files).filter(
              f => f.type.startsWith("video/") || f.type.startsWith("audio/") || f.type.startsWith("image/"),
            );
            if (files.length === 0)
              return;
            e.preventDefault();
            onDropFiles(files, trackId, time);
          }}
        >
          {hasNoClips
            ? (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex size-12 items-center justify-center rounded-full bg-neutral-900">
                      <FilmIcon className="size-6 text-neutral-600" />
                    </div>
                    <p className="text-sm font-medium text-neutral-600">タイムラインにクリップを追加してください</p>
                  </div>
                </div>
              )
            : (
                <>
                  {/* Canvas Ruler */}
                  {/* <TimelineRuler
                    duration={duration}
                    zoomLevel={zoomLevel}
                    scrollContainerRef={scrollContainerRef}
                    onClick={time => onSeek(time)}
                  /> */}

                  {/* Timeline Markers overlay */}
                  {markers.length > 0 && onMarkerClick && onMarkerDelete && onMarkerUpdate && (
                    <TimelineMarkers
                      markers={markers}
                      zoomLevel={zoomLevel}
                      scrollLeft={scrollLeft}
                      viewportWidth={viewportWidth}
                      onMarkerClick={onMarkerClick}
                      onMarkerDoubleClick={marker => onMarkerUpdate(marker.id, {})}
                      onMarkerDelete={onMarkerDelete}
                      onMarkerUpdate={onMarkerUpdate}
                    />
                  )}

                  {/* Tracks Render */}
                  <div className="relative min-w-full" style={{ width: `${totalWidth}px` }}>
                    {/* Playhead Line (Interactive) */}
                    <div
                      className="group/playhead absolute inset-y-0 z-50"
                      style={{ left: `${currentTime * zoomLevel}px` }}
                    >
                      {/* Hit Area */}
                      <div
                        className="absolute -left-2 z-50 h-full w-4 cursor-ew-resize"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          setIsDraggingPlayhead(true);
                        }}
                      />
                      {/* Visual Line — Premiere blue */}
                      <div
                        className={`pointer-events-none absolute left-0 h-full w-px ${
                          isDraggingPlayhead ? "bg-blue-300 shadow-[0_0_10px_rgba(96,165,250,0.6)]" : "bg-blue-500"
                        }`}
                      />
                      {/* Head/Handle — Premiere inverted triangle */}
                      <div
                        className={`pointer-events-none absolute top-0 -left-[5.5px] size-0 border-x-[6px] border-t-8 border-x-transparent transition-colors ${
                          isDraggingPlayhead
                            ? "border-t-blue-300"
                            : "border-t-blue-500 group-hover/playhead:border-t-blue-400"
                        }`}
                      />
                    </div>

                    {/* Snap Indicator Line */}
                    {snapIndicator !== null && (
                      <div
                        className="pointer-events-none absolute inset-y-0 z-50 w-px bg-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.5)]"
                        style={{ left: `${snapIndicator * zoomLevel}px` }}
                      />
                    )}

                    {/* Marquee Selection Box */}
                    {selectionBox && (
                      <div
                        className="pointer-events-none absolute z-60 border border-blue-400/40 bg-blue-500/15"
                        style={{
                          left: selectionBox.x,
                          top: selectionBox.y,
                          width: selectionBox.w,
                          height: selectionBox.h,
                        }}
                      />
                    )}

                    {/* Track Rows */}
                    {tracks.map((track) => {
                      const trackClips = visibleClipsByTrack[track.id] || [];

                      return (
                        <div
                          key={track.id}
                          className="group/track relative h-20 border-b border-neutral-800/60 bg-neutral-950"
                        >
                          {/* Premiere-style subtle grid lines */}
                          <div
                            className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,transparent_99%,rgba(255,255,255,0.03)_100%)] opacity-100"
                            style={{ backgroundSize: `${zoomLevel}px 100%` }}
                          />

                          {trackClips.map((clip, index) => {
                            const media = mediaMap[clip.mediaId];
                            const isSelected = selectedClipIds.includes(clip.id);

                            return (
                              <TimelineClipItem
                                key={clip.id}
                                clip={clip}
                                media={media}
                                track={track}
                                zoomLevel={zoomLevel}
                                isSelected={isSelected}
                                tool={tool}
                                onMouseDown={(e, mode) => handleMouseDownClip(e, clip, mode)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setContextMenu({ x: e.clientX, y: e.clientY, clipId: clip.id });
                                  if (!selectedClipIds.includes(clip.id)) {
                                    onSelectClips([clip.id]);
                                  }
                                }}
                                onKeyDown={(_e) => { // FIXME: unused (existing key handling)
                                  // existing key handling
                                }}
                                tabIndex={index === 0 ? 0 : -1}
                              />
                            );
                          })}
                        </div>
                      );
                    })}

                    {/* Empty track rows up to 50 */}
                    {Array.from({ length: Math.max(0, 50 - tracks.length) }, (_, i) => (
                      <div
                        key={`empty-${i}`}
                        className="h-20 border-b border-neutral-800/40 bg-neutral-950"
                      />
                    ))}
                  </div>
                </>
              )}
        </div>

        {/* Context Menu */}
        {contextMenu && (
          <TimelineContextMenu
            x={contextMenu.x}
            y={contextMenu.y}
            clipId={contextMenu.clipId}
            clips={clips}
            tracks={tracks}
            mediaMap={mediaMap}
            currentTime={currentTime}
            selectedClipIds={selectedClipIds}
            onSplitClip={onSplitClip}
            onDuplicateClip={onDuplicateClip}
            onDetachAudio={onDetachAudio}
            onRippleDeleteClip={onRippleDeleteClip}
            onDeleteClip={onDeleteClip}
            onExportAudio={onExportAudio}
            onClose={() => setContextMenu(null)}
          />
        )}
      </div>
    </div>
  );
});
