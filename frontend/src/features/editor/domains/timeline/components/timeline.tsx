"use client";

import type * as React from "react";
import type { PlaybackRate } from "../../../constants";
import type { HighlightRegion, Marker, MediaItem, TextOverlayStyle, TimelineClip, Track } from "../../../types";
import { Lock, Unlock, Volume2, VolumeX } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { textOverlayStyleSchema } from "../../../schemas";
import { useTimelineDrag } from "../hooks/use-timeline-drag";
import { useTimelineSelection } from "../hooks/use-timeline-selection";
import { useTimelineSnap } from "../hooks/use-timeline-snap";
import { useScrollPosition } from "../hooks/use-virtualized-clips";
import { getTimelineContentWidth, getZoomAnchoredScrollLeft, getZoomToFit } from "../utils/timeline-scale";
import { getVisibleTracks, TIMELINE_TRACK_HEIGHT } from "../utils/timeline-tracks";
import { TimelineClipItem } from "./timeline-clip";
import { TimelineHighlights } from "./timeline-highlights";
import { TimelineMarkers } from "./timeline-markers";
import { TimelineRuler } from "./timeline-ruler";
import { TimelineToolbar } from "./timeline-toolbar";

const TRACK_HEADER_WIDTH = 176;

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
  playbackRate: number
  isPreviewFullscreen: boolean
  onPlaybackRateChange: (rate: PlaybackRate) => void
  onTogglePreviewFullscreen: () => void
  onPlayPause: () => void
  onToggleLoop: () => void
  onSeek: (time: number) => void
  onSelectClips: (clipIds: string[]) => void
  onZoomChange: (zoom: number) => void
  onClipUpdate: (clipId: string, changes: Partial<TimelineClip>) => void
  onTrackUpdate: (trackId: string, changes: Partial<Track>) => void
  showWaveforms?: boolean

  onSplitClip: (clipId: string, splitTime: number) => void
  onDeleteClip: (clipIds: string[]) => void
  onDuplicateClip: (clipIds: string[]) => void
  onToolChange: (tool: "select" | "razor") => void
  onDragStart: () => void
  onDragEnd?: () => void
  onAddTextClip?: (trackId: string, start: number) => void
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
  highlights?: HighlightRegion[]
  onOverwriteClips?: (movedClipIds: string[]) => void
  onDropFiles?: (files: File[], trackId: string, time: number) => void
  onDropMedia?: (mediaId: string, trackId: string, time: number) => void
  onDropTextPreset?: (overlay: Partial<TextOverlayStyle>, trackId: string, time: number) => void
  onOpenInspector?: () => void
  activeTab: "timeline" | "errors"
  onTabChange: (tab: "timeline" | "errors") => void
  errorCount: number
  children?: React.ReactNode
};

type TrackHeaderColumnProps = {
  tracks: Track[]
  scrollTop: number
  onTrackUpdate: (trackId: string, changes: Partial<Track>) => void
};

const TrackHeaderColumn = memo(({ tracks, scrollTop, onTrackUpdate }: TrackHeaderColumnProps) => {
  return (
    <div
      className="sticky left-0 z-40 w-44 shrink-0 border-r border-(--border-subtle) bg-(--surface-1)"
      style={{ width: TRACK_HEADER_WIDTH, transform: `translateY(${-scrollTop}px)` }}
      aria-label="トラックヘッダ"
    >
      {tracks.map(track => (
        <div
          key={track.id}
          className="flex h-20 items-center justify-between gap-3 border-b border-(--border-default)/40 px-3 text-base"
          data-track-header={track.id}
        >
          <div className="min-w-0">
            <div className="truncate font-medium text-(--text-primary)" title={track.name}>{track.name}</div>
            <div className="mt-0.5 text-xs text-(--text-tertiary)">{track.id}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              aria-label={track.isMuted ? `${track.name} のミュートを解除` : `${track.name} をミュート`}
              aria-pressed={track.isMuted === true}
              className={`flex size-9 items-center justify-center rounded-sm transition-colors ${
                track.isMuted
                  ? "bg-(--accent-muted) text-(--accent-text)"
                  : "text-(--text-secondary) hover:bg-white/10 hover:text-(--text-primary)"
              }`}
              onClick={() => onTrackUpdate(track.id, { isMuted: !track.isMuted })}
            >
              {track.isMuted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </button>
            <button
              type="button"
              aria-label={track.isLocked ? `${track.name} のロックを解除` : `${track.name} をロック`}
              aria-pressed={track.isLocked === true}
              className={`flex size-9 items-center justify-center rounded-sm transition-colors ${
                track.isLocked
                  ? "bg-(--accent-muted) text-(--accent-text)"
                  : "text-(--text-secondary) hover:bg-white/10 hover:text-(--text-primary)"
              }`}
              onClick={() => onTrackUpdate(track.id, { isLocked: !track.isLocked })}
            >
              {track.isLocked ? <Lock className="size-4" /> : <Unlock className="size-4" />}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
});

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
  playbackRate,
  isPreviewFullscreen,
  onPlaybackRateChange,
  onTogglePreviewFullscreen,
  onPlayPause,
  onToggleLoop,
  onSeek,
  onSelectClips,
  onZoomChange,
  onClipUpdate,
  onTrackUpdate,
  showWaveforms = true,

  onSplitClip,
  onDeleteClip: _onDeleteClip,
  onDuplicateClip: _onDuplicateClip,
  onToolChange,
  onDragStart,
  onDragEnd,

  onAddTextClip: _onAddTextClip,
  frameRate = 30,
  historyCount = 0,
  futureCount = 0,
  onUndo,
  onRedo,
  onShowShortcuts: _onShowShortcuts,
  markers = [],
  onAddMarker: _onAddMarker,
  onMarkerClick,
  onMarkerDelete,
  onMarkerUpdate,
  highlights = [],
  onOverwriteClips,
  onDropFiles,
  onDropMedia,
  onDropTextPreset,
  onOpenInspector,
  activeTab,
  onTabChange,
  errorCount,
  children,
}: TimelineProps) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const [isDraggingPlayhead, setIsDraggingPlayhead] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [timelineScrollTop, setTimelineScrollTop] = useState(0);
  const timelineWrapperRef = useRef<HTMLDivElement>(null);
  const previousZoomLevelRef = useRef(zoomLevel);
  const currentTimeRef = useRef(currentTime);
  const durationRef = useRef(duration);
  const maxClipEndRef = useRef(0);
  const isPlayingRef = useRef(isPlaying);
  // Zoom to Fit 直後に scrollLeft を 0 に戻すためのフラグ (アンカー補正より優先)。
  const pendingFitScrollResetRef = useRef(false);

  currentTimeRef.current = currentTime;
  durationRef.current = duration;
  isPlayingRef.current = isPlaying;

  const { scrollLeft, viewportWidth } = useScrollPosition(scrollContainerRef);

  const handleTimelineScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    setTimelineScrollTop(e.currentTarget.scrollTop);
  }, []);

  useLayoutEffect(() => {
    const previousZoomLevel = previousZoomLevelRef.current;
    previousZoomLevelRef.current = zoomLevel;

    if (previousZoomLevel === zoomLevel)
      return;

    const container = scrollContainerRef.current;
    if (!container)
      return;

    // Zoom to Fit 直後は全体を先頭から表示する (アンカー補正より優先)。
    if (pendingFitScrollResetRef.current) {
      pendingFitScrollResetRef.current = false;
      container.scrollLeft = 0;
      return;
    }

    // 再生中の追従は playback effect が責務を持つため、ズーム時のアンカー補正は行わない。
    if (isPlayingRef.current)
      return;

    container.scrollLeft = getZoomAnchoredScrollLeft({
      currentTime: currentTimeRef.current,
      oldZoom: previousZoomLevel,
      newZoom: zoomLevel,
      scrollLeft: container.scrollLeft,
      clientWidth: container.clientWidth,
      duration: durationRef.current,
      maxClipEnd: maxClipEndRef.current,
    });
  }, [zoomLevel]);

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

  const displayedTracks = useMemo(() => getVisibleTracks(clips, tracks), [clips, tracks]);

  const visibleClipsByTrack = useMemo(() => {
    const buffer = 200;
    const startTime = Math.max(0, (scrollLeft - buffer) / zoomLevel);
    const endTime = (scrollLeft + viewportWidth + buffer) / zoomLevel;

    const result: Record<string, TimelineClip[]> = {};
    for (const track of displayedTracks) {
      result[track.id] = clips.filter((clip) => {
        if (clip.trackId !== track.id)
          return false;
        const clipEnd = clip.start + clip.duration;
        return clipEnd >= startTime && clip.start <= endTime;
      });
    }
    return result;
  }, [clips, displayedTracks, scrollLeft, viewportWidth, zoomLevel]);

  const maxClipEnd = useMemo(() => {
    return clips.length > 0 ? Math.max(...clips.map(c => c.start + c.duration)) : 0;
  }, [clips]);

  maxClipEndRef.current = maxClipEnd;

  const totalWidth = useMemo(() => {
    return getTimelineContentWidth({ duration, maxClipEnd, zoom: zoomLevel });
  }, [duration, maxClipEnd, zoomLevel]);

  const {
    snapConfig,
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

  // Zoom to Fit: コンテンツ全長 (全クリップの最大 end 時刻) が表示領域に収まる
  // px/秒 を計算して適用する。表示幅の実体 (scrollContainerRef) がこのコンポーネント
  // にあるため、責務をここに置く。適用後は先頭からの全体表示にするため scrollLeft を
  // 0 に戻す (ズーム変更時のアンカー補正 useLayoutEffect より優先する)。
  const handleZoomToFit = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container)
      return;
    const fitZoom = getZoomToFit({
      contentDuration: maxClipEndRef.current,
      viewportWidth: container.clientWidth,
    });
    if (fitZoom === null)
      return;
    if (fitZoom === zoomLevel) {
      container.scrollLeft = 0;
      return;
    }
    pendingFitScrollResetRef.current = true;
    onZoomChange(fitZoom);
  }, [zoomLevel, onZoomChange]);

  const { dragState, snapIndicator, handleMouseDownClip, handleDragMove, handleDragEnd } = useTimelineDrag({
    clips,
    tracks: displayedTracks,
    selectedClipIds,
    zoomLevel,
    tool,
    snapEnabled: snapConfig.enabled,
    getSnapTime,
    onClipUpdate,
    onSelectClips,
    onSplitClip,
    onDragStart,
    onDragEnd,
    onOverwriteClips: onOverwriteClips || (() => {}),
    scrollContainerRef,
  });

  const { isSelecting, selectionBox, handleMouseDownBackground, handleSelectionMove, handleSelectionEnd }
    = useTimelineSelection({
      clips,
      tracks: displayedTracks,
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

  return (
    <div
      className={`${className || ""} relative z-10 flex flex-1 flex-col overflow-hidden bg-(--surface-0) transition-none select-none`}
      style={style}
      role="region"
      aria-label="Video timeline"
      aria-description="Multi-track timeline for video, audio, and text editing"
    >
      {/* Toolbar */}
      <TimelineToolbar
        activeTab={activeTab}
        onTabChange={onTabChange}
        errorCount={errorCount}
        currentTime={currentTime}
        duration={duration}
        isPlaying={isPlaying}
        isLooping={isLooping}
        zoomLevel={zoomLevel}
        selectedClipCount={selectedClipIds.length}
        snapConfig={snapConfig}
        frameRate={frameRate}
        historyCount={historyCount}
        futureCount={futureCount}
        playbackRate={playbackRate}
        isPreviewFullscreen={isPreviewFullscreen}
        onPlaybackRateChange={onPlaybackRateChange}
        onTogglePreviewFullscreen={onTogglePreviewFullscreen}
        onToggleSnapEnabled={toggleSnapEnabled}
        onToggleSnapOption={toggleSnapOption}
        onGridIntervalChange={setGridInterval}
        onUndo={onUndo}
        onRedo={onRedo}
        onPlayPause={onPlayPause}
        onSeek={onSeek}
        onToggleLoop={onToggleLoop}
        onZoomChange={onZoomChange}
        onZoomToFit={handleZoomToFit}
      />

      {activeTab === "errors" && children
        ? (
            <div className="flex min-h-0 flex-1 overflow-hidden">{children}</div>
          )
        : null}

      <div
        ref={timelineWrapperRef}
        className={`relative flex min-h-0 flex-1 flex-col overflow-hidden ${tool === "razor" ? "cursor-crosshair" : ""}`}
        id="timeline-wrapper"
        style={{ display: activeTab === "timeline" ? undefined : "none" }}
      >

        <div className="flex h-8 shrink-0 border-b border-(--border-subtle) bg-(--surface-1)">
          <div className="sticky left-0 z-40 w-44 shrink-0 border-r border-(--border-subtle) bg-(--surface-1)" style={{ width: TRACK_HEADER_WIDTH }} />
          <TimelineRuler
            duration={duration}
            zoomLevel={zoomLevel}
            scrollContainerRef={scrollContainerRef}
            onClick={onSeek}
          />
        </div>

        {/* Scrollable Timeline */}
        <div className="flex min-h-0 flex-1 overflow-hidden bg-(--surface-0)">
          <div className="w-44 shrink-0 overflow-hidden bg-(--surface-1)" style={{ width: TRACK_HEADER_WIDTH }}>
            <TrackHeaderColumn tracks={displayedTracks} scrollTop={timelineScrollTop} onTrackUpdate={onTrackUpdate} />
          </div>
          <div
            ref={scrollContainerRef}
            className={`relative min-h-0 flex-1 overflow-x-auto overflow-y-auto bg-(--surface-0) transition-[outline] [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${isDraggingFile ? "outline-2 -outline-offset-2 outline-(--accent-primary)/60 outline-dashed" : ""}`}
            onScroll={handleTimelineScroll}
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
              const trackIndex = Math.floor(y / TIMELINE_TRACK_HEIGHT);

              let trackId: string;
              if (trackIndex < 0) {
                trackId = displayedTracks[0]?.id ?? tracks[0]?.id ?? "v1";
              }
              else if (trackIndex < displayedTracks.length) {
                trackId = displayedTracks[trackIndex]?.id ?? displayedTracks[0]?.id ?? tracks[0]?.id ?? "v1";
              }
              else {
                trackId = displayedTracks[displayedTracks.length - 1]?.id ?? tracks[tracks.length - 1]?.id ?? "v1";
              }
              const targetTrack = tracks.find(track => track.id === trackId);
              if (targetTrack?.isLocked) {
                e.preventDefault();
                return;
              }

              // Handle text preset drop
              const textPresetData = e.dataTransfer.getData("application/vnd.vodai.text-preset");
              if (textPresetData && onDropTextPreset) {
                e.preventDefault();
                try {
                  const parsed = textOverlayStyleSchema.partial().safeParse(JSON.parse(textPresetData));
                  if (parsed.success)
                    onDropTextPreset(parsed.data, trackId, time);
                }
                catch { /* invalid JSON */ }
                return;
              }

              // Handle text font drop (create text with that font)
              const textFontData = e.dataTransfer.getData("application/vnd.vodai.text-font");
              if (textFontData && onDropTextPreset) {
                e.preventDefault();
                try {
                  const parsed = textOverlayStyleSchema.partial().safeParse(JSON.parse(textFontData));
                  if (parsed.success)
                    onDropTextPreset(parsed.data, trackId, time);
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
            {/* Timeline Markers overlay */}
            {markers.length > 0 && onMarkerClick && onMarkerDelete && onMarkerUpdate && (
              <TimelineMarkers
                markers={markers}
                zoomLevel={zoomLevel}
                scrollLeft={scrollLeft}
                viewportWidth={viewportWidth}
                onMarkerClick={onMarkerClick}
                onMarkerDelete={onMarkerDelete}
                onMarkerUpdate={onMarkerUpdate}
              />
            )}

            {/* Highlight regions overlay */}
            {highlights.length > 0 && (
              <TimelineHighlights
                highlights={highlights}
                zoomLevel={zoomLevel}
                scrollLeft={scrollLeft}
                viewportWidth={viewportWidth}
                onSeek={onSeek}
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
                    isDraggingPlayhead ? "bg-(--accent-hover) shadow-[0_0_10px_rgba(96,165,250,0.6)]" : "bg-(--accent-primary)"
                  }`}
                />
                {/* Head/Handle — Premiere inverted triangle */}
                <div
                  className={`pointer-events-none absolute top-0 -left-[5.5px] size-0 border-x-[6px] border-t-8 border-x-transparent transition-colors ${
                    isDraggingPlayhead
                      ? "border-t-(--accent-hover)"
                      : "border-t-(--accent-primary) group-hover/playhead:border-t-(--accent-hover)"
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
                  className="pointer-events-none absolute z-60 border border-(--accent-primary)/40 bg-(--accent-primary)/15"
                  style={{
                    left: selectionBox.x,
                    top: selectionBox.y,
                    width: selectionBox.w,
                    height: selectionBox.h,
                  }}
                />
              )}

              {/* Track Rows */}
              {displayedTracks.map((track) => {
                const trackClips = visibleClipsByTrack[track.id] || [];

                return (
                  <div
                    key={track.id}
                    className="group/track relative h-20 border-b border-(--border-default)/40 bg-(--surface-0)"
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
                          showWaveforms={showWaveforms}
                          onClipUpdate={onClipUpdate}
                          onToggleMute={(clipId) => {
                            const current = clip.volume ?? 1;
                            onClipUpdate(clipId, { volume: current === 0 ? 1 : 0 });
                          }}
                          onMouseDown={(e, mode) => handleMouseDownClip(e, clip, mode)}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!selectedClipIds.includes(clip.id)) {
                              onSelectClips([clip.id]);
                            }
                            onOpenInspector?.();
                          }}
                          tabIndex={index === 0 ? 0 : -1}
                        />
                      );
                    })}
                  </div>
                );
              })}

            </div>
          </div>
        </div>

      </div>
    </div>
  );
});
