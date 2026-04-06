"use client";

import type { CallbackListener, PlayerRef } from "@remotion/player";
import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import type { CollectedStyle, TailwindConfig } from "../../workspace/services/workspace-bundler";
import { Player } from "@remotion/player";
import { memo, useCallback, useEffect, useRef } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Grid3x3Icon, MaximizeIcon, VideoIcon } from "../../../shared/components/icons";
import { PreviewIFrame } from "./preview-iframe";
import { PreviewOverlay } from "./preview-overlay";

export type PreviewPlayerProps = {
  isPlaying: boolean
  currentTime: number
  timelineClips: TimelineClip[]
  tracks: Track[]
  mediaMap: Record<string, MediaItem>
  playerZoom: number
  isSafeGuidesVisible: boolean
  compositionWidth: number
  compositionHeight: number
  fps: number
  durationInFrames: number
  onTimeChange: (time: number) => void
  onPlayStateChange: (playing: boolean) => void
  onPlay: () => void
  onTogglePlay: () => void
  onZoomReset: () => void
  onToggleSafeGuides: () => void
  onToggleCinemaMode: () => void
  userComponent?: React.ComponentType<Record<string, unknown>> | null
  buildError?: string | null
  collectedStyles?: CollectedStyle[]
  tailwindConfig?: TailwindConfig
  selectedClipIds?: string[]
  onSelectClips?: (ids: string[]) => void
  onClipUpdate?: (id: string, chg: Partial<TimelineClip>) => void
};

/**
 * Preview area with Remotion Player.
 * Renders the MainComposition inside the Remotion Player for real-time preview.
 */
export const PreviewPlayer = memo(({
  isPlaying,
  currentTime,
  playerZoom,
  isSafeGuidesVisible,
  timelineClips,
  tracks: _tracks,
  mediaMap: _mediaMap,
  compositionWidth,
  compositionHeight,
  fps,
  durationInFrames,
  onTimeChange,
  onPlayStateChange,
  onPlay: _onPlay,
  onTogglePlay: _onTogglePlay,
  onZoomReset,
  onToggleSafeGuides,
  onToggleCinemaMode,
  userComponent,
  buildError,
  collectedStyles,
  tailwindConfig,
  selectedClipIds = [],
  onSelectClips,
  onClipUpdate,
}: PreviewPlayerProps) => {
  const playerRef = useRef<PlayerRef>(null);
  const lastSyncedFrameRef = useRef<number | null>(null);
  const lastEmittedFrameRef = useRef<number | null>(null);
  // seek 中の pause→play 振動を抑制するフラグ
  const isSeekingRef = useRef(false);
  const hasClips = timelineClips.length > 0;

  // コールバックを ref に保持して、イベントリスナーの再登録を防ぐ
  const onTimeChangeRef = useRef(onTimeChange);
  onTimeChangeRef.current = onTimeChange;
  const onPlayStateChangeRef = useRef(onPlayStateChange);
  onPlayStateChangeRef.current = onPlayStateChange;
  const fpsRef = useRef(fps);
  fpsRef.current = fps;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  // Player イベントリスナーの登録。
  // userComponent が変わると Player DOM が再マウントされるため再登録が必要。
  // コールバックは ref 経由で呼ぶので、依存配列は userComponent のみ。
  useEffect(() => {
    const player = playerRef.current;
    if (!player)
      return;

    const onFrameUpdate: CallbackListener<"frameupdate"> = ({ detail }) => {
      lastSyncedFrameRef.current = detail.frame;
      if (lastEmittedFrameRef.current !== detail.frame) {
        lastEmittedFrameRef.current = detail.frame;
        onTimeChangeRef.current(detail.frame / fpsRef.current);
      }
    };
    const onPlayerPlay: CallbackListener<"play"> = () => {
      if (!isSeekingRef.current)
        onPlayStateChangeRef.current(true);
    };
    const onPlayerPause: CallbackListener<"pause"> = () => {
      if (!isSeekingRef.current)
        onPlayStateChangeRef.current(false);
    };
    const onPlayerEnded: CallbackListener<"ended"> = () => {
      onPlayStateChangeRef.current(false);
    };

    player.addEventListener("frameupdate", onFrameUpdate);
    player.addEventListener("play", onPlayerPlay);
    player.addEventListener("pause", onPlayerPause);
    player.addEventListener("ended", onPlayerEnded);

    // Player 再マウント直後: 現在フレームを再シークしてキャッシュを無効化し、
    // isPlaying 状態と Player 状態を一致させる
    if (isPlayingRef.current && !player.isPlaying()) {
      player.play();
    }
    else if (!isPlayingRef.current) {
      const frame = player.getCurrentFrame();
      player.seekTo(frame);
    }

    return () => {
      player.removeEventListener("frameupdate", onFrameUpdate);
      player.removeEventListener("play", onPlayerPlay);
      player.removeEventListener("pause", onPlayerPause);
      player.removeEventListener("ended", onPlayerEnded);
    };
  }, [userComponent]);

  // isPlaying 状態と Player の実際の再生状態を同期する
  useEffect(() => {
    const player = playerRef.current;
    if (!player)
      return;

    if (isPlaying && !player.isPlaying()) {
      player.play();
    }
    else if (!isPlaying && player.isPlaying()) {
      player.pause();
    }
  }, [isPlaying]);

  // seek 処理: 再生中の seek は pause → seek → play で確実に反映する。
  // isSeekingRef で pause/play イベントの振動を抑制する。
  const seekToTime = useCallback((time: number) => {
    const player = playerRef.current;
    if (!player)
      return;

    const targetFrame = Math.max(0, Math.round(time * fpsRef.current));
    const currentFrame = lastSyncedFrameRef.current ?? player.getCurrentFrame();
    if (Math.abs(targetFrame - currentFrame) <= 1)
      return;

    lastSyncedFrameRef.current = targetFrame;

    if (player.isPlaying()) {
      isSeekingRef.current = true;
      player.pause();
      player.seekTo(targetFrame);
      player.play();
      isSeekingRef.current = false;
    }
    else {
      player.seekTo(targetFrame);
    }
  }, []);

  useEffect(() => {
    seekToTime(currentTime);
  }, [currentTime, seekToTime]);

  return (
    <TooltipProvider delayDuration={300}>
      <div
        className="relative flex min-h-[200px] w-full flex-1 items-center justify-center overflow-hidden bg-(--surface-1) p-4"
        role="region"
        aria-label="Video preview player"
        aria-description="Preview area for Remotion playback"
      >
        {isSafeGuidesVisible && (
          <div
            className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center"
            style={{ transform: `scale(${playerZoom})` }}
          >
            <div className="absolute aspect-video size-[90%] border border-dashed border-white/20" />
            <div className="absolute aspect-video size-[80%] border border-cyan-500/30" />
          </div>
        )}

        <div className="absolute top-3 right-3 z-50 flex items-center gap-1.5 rounded-lg border border-white/6 bg-black/70 p-1 backdrop-blur-sm">
          <div className="h-4 w-px bg-white/10" />
          <button
            type="button"
            onClick={onZoomReset}
            className="rounded-sm px-2 py-1 text-[10px] text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
          >
            Fit
          </button>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleSafeGuides}
                className={`rounded-sm p-1.5 transition-colors ${isSafeGuidesVisible ? "bg-(--accent-muted) text-(--accent-text)" : "text-(--text-secondary) hover:bg-white/10 hover:text-(--text-primary)"}`}
                aria-label={isSafeGuidesVisible ? "Hide safe guides" : "Show safe guides"}
              >
                <Grid3x3Icon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Safe area guides
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleCinemaMode}
                className="rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
                aria-label="Cinema mode"
              >
                <MaximizeIcon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Cinema mode
            </TooltipContent>
          </Tooltip>
        </div>

        <div
          className="relative aspect-video max-h-full w-full overflow-hidden rounded-sm border border-white/4 bg-black shadow-2xl"
          style={{ transform: `scale(${playerZoom})`, background: "#000" }}
        >
          {/* Hide text overlays in Player — overlay renders them instead for accurate positioning */}
          <style>{"[data-vodai-text-overlay] { visibility: hidden !important; }"}</style>
          {/* Remotion Player — fills entire container, no controls (controlled via timeline) */}
          {userComponent
            ? (
                <PreviewIFrame
                  collectedStyles={collectedStyles ?? []}
                  tailwindConfig={tailwindConfig ?? { enabled: false, themeCSS: "", cdnUrl: "" }}
                >
                  <Player
                    ref={playerRef}
                    component={userComponent}
                    inputProps={{}}
                    compositionWidth={compositionWidth}
                    compositionHeight={compositionHeight}
                    durationInFrames={Math.max(1, durationInFrames)}
                    fps={fps}
                    style={{ width: "100%", height: "100%" }}
                    clickToPlay
                    loop
                    acknowledgeRemotionLicense
                  />
                </PreviewIFrame>
              )
            : null}

          {/* Visual editing overlay — exact same area as Player */}
          {onSelectClips && onClipUpdate && (
            <PreviewOverlay
              clips={timelineClips}
              currentTime={currentTime}
              selectedClipIds={selectedClipIds}
              compositionWidth={compositionWidth}
              compositionHeight={compositionHeight}
              playerZoom={playerZoom}
              onSelectClip={(id) => { onSelectClips(id ? [id] : []); }}
              onClipUpdate={onClipUpdate}
            />
          )}

          {/* Empty state overlay */}
          {!hasClips && !userComponent && (
            <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center text-(--text-tertiary)">
              <VideoIcon className="mb-4 size-16 opacity-20" />
              <p className="text-sm font-medium text-(--text-secondary)">タイムラインにクリップを追加してください</p>
            </div>
          )}
        </div>

        {/* Build error overlay */}
        {buildError && (
          <div className="pointer-events-none absolute inset-0 z-40 flex items-end justify-center p-4">
            <div className="pointer-events-auto max-h-40 w-full max-w-2xl overflow-auto rounded-lg border border-red-500/30 bg-red-950/90 p-4 backdrop-blur-sm">
              <p className="mb-1 text-xs font-medium text-red-400">Build Error</p>
              <pre className="font-mono text-xs whitespace-pre-wrap text-red-300">{buildError}</pre>
            </div>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
});

PreviewPlayer.displayName = "PreviewPlayer";

export default PreviewPlayer;
