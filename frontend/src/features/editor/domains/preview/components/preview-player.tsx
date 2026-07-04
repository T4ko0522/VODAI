"use client";

import type { CallbackListener, PlayerRef } from "@remotion/player";
import type * as React from "react";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import { Player } from "@remotion/player";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Grid3x3Icon,
  MaximizeIcon,
  VideoIcon,
} from "../../../shared/components/icons";
import { MainComposition } from "../compositions/main-composition";
import { PreviewOverlay } from "./preview-overlay";

const MASTER_VOLUME_STORAGE_KEY = "vodai:editor:master-volume";

type MasterAudioSettings = {
  volume: number
  muted: boolean
};

function readMasterAudioSettings(): MasterAudioSettings {
  if (typeof window === "undefined")
    return { volume: 1, muted: false };

  const saved = localStorage.getItem(MASTER_VOLUME_STORAGE_KEY);
  if (!saved)
    return { volume: 1, muted: false };

  try {
    const parsed = JSON.parse(saved) as { volume?: unknown, muted?: unknown };
    return {
      volume: typeof parsed.volume === "number" ? Math.min(1, Math.max(0, parsed.volume)) : 1,
      muted: parsed.muted === true,
    };
  }
  catch {
    return { volume: 1, muted: false };
  }
}

function applyMasterAudioSettings(player: PlayerRef, { volume, muted }: MasterAudioSettings): void {
  player.setVolume(volume);
  if (muted || volume === 0)
    player.mute();
  else
    player.unmute();
}

function clampFrame(frame: number, durationInFrames: number): number {
  return Math.max(0, Math.min(Math.max(0, durationInFrames - 1), frame));
}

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
  /** プレビュー再生速度。タイムラインツールバーの倍速メニューから制御される */
  playbackRate: number
  /** フルスクリーン対象となるプレビュー領域の ref (use-preview-fullscreen が管理) */
  fullscreenContainerRef?: React.RefObject<HTMLDivElement | null>
  onTimeChange: (time: number) => void
  onPlayStateChange: (playing: boolean) => void
  onZoomReset: () => void
  onToggleSafeGuides: () => void
  onToggleCinemaMode: () => void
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
  tracks,
  mediaMap,
  compositionWidth,
  compositionHeight,
  fps,
  durationInFrames,
  playbackRate,
  fullscreenContainerRef,
  onTimeChange,
  onPlayStateChange,
  onZoomReset,
  onToggleSafeGuides,
  onToggleCinemaMode,
  selectedClipIds = [],
  onSelectClips,
  onClipUpdate,
}: PreviewPlayerProps) => {
  const playerRef = useRef<PlayerRef>(null);
  const lastSyncedFrameRef = useRef<number | null>(null);
  const lastEmittedFrameRef = useRef<number | null>(null);
  const hasClips = timelineClips.length > 0;
  const [masterAudioSettings, setMasterAudioSettings] = useState(readMasterAudioSettings);
  const lastPersistedMasterAudioSettingsRef = useRef<MasterAudioSettings | null>(masterAudioSettings);
  const masterAudioSettingsRef = useRef(masterAudioSettings);
  masterAudioSettingsRef.current = masterAudioSettings;
  const { muted: isMuted, volume: masterVolume } = masterAudioSettings;
  const isMasterAudioEffectivelyMuted = isMuted || masterVolume === 0;

  const compositionInputProps = useMemo(() => ({
    clips: timelineClips,
    tracks,
    mediaMap,
  }), [timelineClips, tracks, mediaMap]);

  // コールバックを ref に保持して、イベントリスナーの再登録を防ぐ
  const onTimeChangeRef = useRef(onTimeChange);
  onTimeChangeRef.current = onTimeChange;
  const onPlayStateChangeRef = useRef(onPlayStateChange);
  onPlayStateChangeRef.current = onPlayStateChange;
  const fpsRef = useRef(fps);
  fpsRef.current = fps;

  // Player イベントリスナーの登録。
  // component は安定参照（MainComposition）なので Player は再マウントしない。
  // マウント時に一度だけ登録し、コールバックは ref 経由で最新を呼ぶ。
  useEffect(() => {
    const player = playerRef.current;
    if (!player)
      return;

    applyMasterAudioSettings(player, masterAudioSettingsRef.current);

    const onFrameUpdate: CallbackListener<"frameupdate"> = ({ detail }) => {
      lastSyncedFrameRef.current = detail.frame;
      if (lastEmittedFrameRef.current !== detail.frame) {
        lastEmittedFrameRef.current = detail.frame;
        onTimeChangeRef.current(detail.frame / fpsRef.current);
      }
    };
    const onPlayerPlay: CallbackListener<"play"> = () => {
      onPlayStateChangeRef.current(true);
    };
    const onPlayerPause: CallbackListener<"pause"> = () => {
      onPlayStateChangeRef.current(false);
    };
    const onPlayerEnded: CallbackListener<"ended"> = () => {
      onPlayStateChangeRef.current(false);
    };

    player.addEventListener("frameupdate", onFrameUpdate);
    player.addEventListener("play", onPlayerPlay);
    player.addEventListener("pause", onPlayerPause);
    player.addEventListener("ended", onPlayerEnded);

    return () => {
      player.removeEventListener("frameupdate", onFrameUpdate);
      player.removeEventListener("play", onPlayerPlay);
      player.removeEventListener("pause", onPlayerPause);
      player.removeEventListener("ended", onPlayerEnded);
    };
  }, []);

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

  // seek 処理: Remotion Player は再生中でも seekTo を受け付けて再生を継続する。
  // pause→seekTo→play の振動を避けるため、seekTo のみを呼ぶ。
  const seekToTime = useCallback((time: number) => {
    const player = playerRef.current;
    if (!player)
      return;

    const targetFrame = clampFrame(Math.round(time * fpsRef.current), durationInFrames);
    const currentFrame = lastSyncedFrameRef.current ?? player.getCurrentFrame();
    if (Math.abs(targetFrame - currentFrame) <= 1)
      return;

    lastSyncedFrameRef.current = targetFrame;
    player.seekTo(targetFrame);
  }, [durationInFrames]);

  useEffect(() => {
    seekToTime(currentTime);
  }, [currentTime, seekToTime]);

  useEffect(() => {
    const nextSettings = { volume: masterVolume, muted: isMuted };
    const lastPersistedSettings = lastPersistedMasterAudioSettingsRef.current;
    if (
      typeof window !== "undefined"
      && (!lastPersistedSettings
        || lastPersistedSettings.volume !== nextSettings.volume
        || lastPersistedSettings.muted !== nextSettings.muted)
    ) {
      localStorage.setItem(MASTER_VOLUME_STORAGE_KEY, JSON.stringify(nextSettings));
      lastPersistedMasterAudioSettingsRef.current = nextSettings;
    }

    const player = playerRef.current;
    if (!player)
      return;

    applyMasterAudioSettings(player, nextSettings);
  }, [isMuted, masterVolume]);

  const MasterVolumeIcon = isMasterAudioEffectivelyMuted
    ? VolumeX
    : masterVolume < 0.5
      ? Volume1
      : Volume2;

  const toggleMasterMute = useCallback(() => {
    setMasterAudioSettings(prev => ({ ...prev, muted: !prev.muted }));
  }, []);

  return (
    <TooltipProvider delayDuration={300}>
      {/* min-h-0: プレビューの実質最小高は use-editor-resize.ts の timeline maxH クランプ (window.innerHeight - 300) が保証する前提 */}
      <div
        ref={fullscreenContainerRef}
        className="relative flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden bg-(--surface-1) p-4"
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
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={toggleMasterMute}
                className="rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
                aria-label={isMasterAudioEffectivelyMuted ? "Unmute preview audio" : "Mute preview audio"}
              >
                <MasterVolumeIcon className="size-3.5" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Preview volume
            </TooltipContent>
          </Tooltip>
          <input
            type="range"
            min="0"
            max="100"
            step="1"
            value={Math.round(masterVolume * 100)}
            onChange={(event) => {
              setMasterAudioSettings({ volume: Number(event.target.value) / 100, muted: false });
            }}
            className="h-1 w-24 cursor-pointer appearance-none rounded-lg bg-white/15 [&::-moz-range-thumb]:size-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
            aria-label="Preview monitoring volume"
          />
          <div className="h-4 w-px bg-white/10" />
          <button
            type="button"
            onClick={onZoomReset}
            className="rounded-sm px-2 py-1 text-xs text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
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
          {/* Remotion Player — MainComposition を安定コンポーネントとして使用し、
              inputProps でデータを渡す。component 参照が不変なので Player は再マウントしない。 */}
          <Player
            ref={playerRef}
            component={MainComposition}
            inputProps={compositionInputProps}
            compositionWidth={compositionWidth}
            compositionHeight={compositionHeight}
            durationInFrames={Math.max(1, durationInFrames)}
            fps={fps}
            style={{ width: "100%", height: "100%" }}
            clickToPlay
            spaceKeyToPlayOrPause={false}
            playbackRate={playbackRate}
            loop
            acknowledgeRemotionLicense
          />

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
          {!hasClips && (
            <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center text-(--text-tertiary)">
              <VideoIcon className="mb-4 size-16 opacity-20" />
              <p className="text-sm font-medium text-(--text-secondary)">タイムラインにクリップを追加してください</p>
            </div>
          )}
        </div>

      </div>
    </TooltipProvider>
  );
});

PreviewPlayer.displayName = "PreviewPlayer";

export default PreviewPlayer;
