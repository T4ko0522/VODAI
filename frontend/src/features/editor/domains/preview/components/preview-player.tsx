"use client";

import type { CallbackListener, PlayerRef } from "@remotion/player";
import type { MediaItem, TimelineClip, Track } from "../../../types";
import { Player } from "@remotion/player";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  Grid3x3Icon,
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
  VideoIcon,
} from "../../../shared/components/icons";
import { MainComposition } from "../compositions/main-composition";
import { PreviewOverlay } from "./preview-overlay";

const MASTER_VOLUME_STORAGE_KEY = "vodai:editor:master-volume";
const PLAYBACK_RATES = [0.25, 0.5, 1, 1.5, 2] as const;

type PlaybackRate = typeof PLAYBACK_RATES[number];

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

function formatTimecode(seconds: number, frameRate: number): string {
  const safeSeconds = Math.max(0, seconds);
  // 秒から直接 mins/secs/frames を導出すると IEEE754 の丸め誤差で 1 フレームずれることがあるため、
  // 総フレーム数へ丸めてから分解する。
  const totalFrames = Math.round(safeSeconds * frameRate);
  const frames = totalFrames % frameRate;
  const secs = Math.floor(totalFrames / frameRate) % 60;
  const mins = Math.floor(totalFrames / frameRate / 60);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}:${frames.toString().padStart(2, "0")}`;
}

function formatPlaybackRate(rate: PlaybackRate): string {
  return `${rate}x`;
}

function subscribeFullscreenChange(onStoreChange: () => void): () => void {
  document.addEventListener("fullscreenchange", onStoreChange);
  return () => {
    document.removeEventListener("fullscreenchange", onStoreChange);
  };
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
  onTimeChange,
  onPlayStateChange,
  onZoomReset,
  onToggleSafeGuides,
  onToggleCinemaMode,
  selectedClipIds = [],
  onSelectClips,
  onClipUpdate,
}: PreviewPlayerProps) => {
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<PlayerRef>(null);
  const lastSyncedFrameRef = useRef<number | null>(null);
  const lastEmittedFrameRef = useRef<number | null>(null);
  const hasClips = timelineClips.length > 0;
  const [masterAudioSettings, setMasterAudioSettings] = useState(readMasterAudioSettings);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  const isFullscreen = useSyncExternalStore(
    subscribeFullscreenChange,
    () => document.fullscreenElement === previewContainerRef.current,
    () => false,
  );
  const lastPersistedMasterAudioSettingsRef = useRef<MasterAudioSettings | null>(masterAudioSettings);
  const masterAudioSettingsRef = useRef(masterAudioSettings);
  masterAudioSettingsRef.current = masterAudioSettings;
  const { muted: isMuted, volume: masterVolume } = masterAudioSettings;
  const isMasterAudioEffectivelyMuted = isMuted || masterVolume === 0;
  const totalDuration = durationInFrames / fps;
  const displayedCurrentTime = Math.min(Math.max(0, currentTime), totalDuration);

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
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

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

  const emitSeekToFrame = useCallback((frame: number) => {
    const player = playerRef.current;
    if (!player)
      return;

    const targetFrame = clampFrame(frame, durationInFrames);
    lastSyncedFrameRef.current = targetFrame;
    lastEmittedFrameRef.current = targetFrame;
    player.seekTo(targetFrame);
    onTimeChangeRef.current(targetFrame / fpsRef.current);
  }, [durationInFrames]);

  const togglePlayback = useCallback(() => {
    onPlayStateChangeRef.current(!isPlayingRef.current);
  }, []);

  const stepFrame = useCallback((direction: 1 | -1) => {
    const player = playerRef.current;
    const currentFrame = player?.getCurrentFrame() ?? Math.round(currentTime * fpsRef.current);
    emitSeekToFrame(currentFrame + direction);
  }, [currentTime, emitSeekToFrame]);

  const jumpToStart = useCallback(() => {
    emitSeekToFrame(0);
  }, [emitSeekToFrame]);

  const jumpToEnd = useCallback(() => {
    emitSeekToFrame(durationInFrames - 1);
  }, [durationInFrames, emitSeekToFrame]);

  const toggleFullscreen = useCallback(() => {
    const previewContainer = previewContainerRef.current;
    if (!previewContainer)
      return;

    if (document.fullscreenElement === previewContainer) {
      document.exitFullscreen?.().catch(() => {});
      return;
    }

    previewContainer.requestFullscreen?.().catch(() => {});
  }, []);

  const transportButtonClass = "flex size-10 items-center justify-center rounded-sm text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)";
  const fullscreenLabel = isFullscreen ? "フルスクリーンを終了" : "フルスクリーンにする";

  return (
    <TooltipProvider delayDuration={300}>
      {/* min-h-0: プレビューの実質最小高は use-editor-resize.ts の timeline maxH クランプ (window.innerHeight - 300) が保証する前提 */}
      <div
        ref={previewContainerRef}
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

        <div className="absolute inset-x-4 bottom-4 z-50 flex justify-center">
          <div className="flex max-w-full items-center gap-2 rounded-lg border border-white/8 bg-black/75 px-3 py-2 text-base text-(--text-secondary) shadow-xl backdrop-blur-sm">
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" onClick={jumpToStart} className={transportButtonClass} aria-label="先頭に移動">
                  <SkipBackIcon className="size-5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Jump to Start</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" onClick={() => stepFrame(-1)} className={transportButtonClass} aria-label="前のフレーム">
                  <ChevronLeftIcon className="size-5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Previous Frame</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={togglePlayback}
                  className="flex size-11 items-center justify-center rounded-sm text-white transition-colors hover:bg-(--accent-primary)/30 hover:text-(--accent-hover)"
                  aria-label={isPlaying ? "一時停止" : "再生"}
                >
                  {isPlaying ? <PauseIcon className="size-5" /> : <PlayIcon className="size-5" />}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">{isPlaying ? "Pause" : "Play"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" onClick={() => stepFrame(1)} className={transportButtonClass} aria-label="次のフレーム">
                  <ChevronRightIcon className="size-5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Next Frame</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" onClick={jumpToEnd} className={transportButtonClass} aria-label="末尾に移動">
                  <SkipForwardIcon className="size-5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">Jump to End</TooltipContent>
            </Tooltip>
            <div className="mx-1 h-6 w-px bg-white/10" />
            <div className="flex min-w-36 items-center gap-1.5 font-mono text-base tabular-nums">
              <span className="font-semibold text-(--accent-primary)">{formatTimecode(displayedCurrentTime, fps)}</span>
              <span className="text-(--text-tertiary)">/</span>
              <span className="text-(--text-secondary)">{formatTimecode(totalDuration, fps)}</span>
            </div>
            <div className="mx-1 h-6 w-px bg-white/10" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex h-10 min-w-14 items-center justify-center rounded-sm px-3 text-base font-medium text-(--text-secondary) transition-colors hover:bg-white/10 hover:text-(--text-primary)"
                  aria-label={`再生速度 ${formatPlaybackRate(playbackRate)}`}
                >
                  {formatPlaybackRate(playbackRate)}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="w-28">
                <DropdownMenuRadioGroup
                  value={String(playbackRate)}
                  onValueChange={(value) => {
                    const nextPlaybackRate = Number(value) as PlaybackRate;
                    if (PLAYBACK_RATES.includes(nextPlaybackRate))
                      setPlaybackRate(nextPlaybackRate);
                  }}
                >
                  {PLAYBACK_RATES.map(rate => (
                    <DropdownMenuRadioItem key={rate} value={String(rate)} className="text-base">
                      {formatPlaybackRate(rate)}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" onClick={toggleFullscreen} className={transportButtonClass} aria-label={fullscreenLabel}>
                  {isFullscreen ? <MinimizeIcon className="size-5" /> : <MaximizeIcon className="size-5" />}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">{isFullscreen ? "Exit Fullscreen" : "Fullscreen"}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
});

PreviewPlayer.displayName = "PreviewPlayer";

export default PreviewPlayer;
