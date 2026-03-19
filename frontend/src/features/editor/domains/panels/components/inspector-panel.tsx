"use client";

import type { MediaItem, TextDropShadow, TextOverlayStyle, TextStroke, TimelineClip, Track } from "../../../types";
import { Camera, Copy, Plus, RotateCcw, Scissors, Snowflake, Trash2, X, Zap } from "lucide-react";
import { memo, useCallback, useMemo, useState } from "react";
import { FilmIcon, InfoIcon, LockIcon, MusicIcon, PauseIcon, PlayIcon, TypeIcon, UnlockIcon, VolumeIcon } from "../../../shared/components/icons";
import {
  ActionButton,
  InfoCard,
  InfoRow,
  PanelContainer,
  PanelContent,
  PanelDivider,
  PanelHeader,
  PanelSection,
} from "../primitives/panel-primitives";

const DEFAULT_STROKE: TextStroke = { color: "#000000", width: 3 };
const DEFAULT_DROP_SHADOW: TextDropShadow = { color: "#000000", offsetX: 2, offsetY: 2, blur: 2 };

type TextDesignSectionProps = {
  textOverlay: TextOverlayStyle
  onUpdate: (updated: TextOverlayStyle) => void
};

function StrokesSection({ textOverlay, onUpdate }: TextDesignSectionProps) {
  const strokes = useMemo(() => textOverlay.strokes ?? [], [textOverlay.strokes]);

  const handleAdd = useCallback(() => {
    onUpdate({ ...textOverlay, strokes: [...strokes, { ...DEFAULT_STROKE }] });
  }, [textOverlay, strokes, onUpdate]);

  const handleRemove = useCallback((index: number) => {
    onUpdate({ ...textOverlay, strokes: strokes.filter((_, i) => i !== index) });
  }, [textOverlay, strokes, onUpdate]);

  const handleChange = useCallback((index: number, changes: Partial<TextStroke>) => {
    const updated = strokes.map((s, i) => (i === index ? { ...s, ...changes } : s));
    onUpdate({ ...textOverlay, strokes: updated });
  }, [textOverlay, strokes, onUpdate]);

  return (
    <PanelSection title="Strokes">
      <div className="flex flex-col gap-2">
        {strokes.map((stroke, i) => (
          <div key={`stroke-${i}`} className="flex items-center gap-2 rounded-md bg-(--surface-1) p-2">
            <input
              type="color"
              value={stroke.color}
              onChange={e => handleChange(i, { color: e.target.value })}
              className="size-7 shrink-0 cursor-pointer rounded-sm border border-(--border-default) bg-transparent"
              aria-label={`フチ ${i + 1} の色`}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-center gap-2">
                <span className="shrink-0 text-[9px] text-(--text-muted)">Width</span>
                <input
                  type="range"
                  min={1}
                  max={20}
                  step={1}
                  value={stroke.width}
                  onChange={e => handleChange(i, { width: Number(e.target.value) })}
                  className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-lg"
                />
                <span className="w-7 text-right font-mono text-[10px] text-(--text-secondary)">
                  {stroke.width}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleRemove(i)}
              className="shrink-0 rounded-sm p-1 text-(--text-muted) hover:bg-(--danger-muted) hover:text-(--danger)"
              aria-label={`フチ ${i + 1} を削除`}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={handleAdd}
          className="flex items-center justify-center gap-1.5 rounded-md border border-dashed border-(--border-default) py-2 text-xs text-(--text-tertiary) transition-all hover:border-(--tertiary) hover:text-(--tertiary)"
        >
          <Plus className="size-3.5" />
          フチを追加
        </button>
      </div>
    </PanelSection>
  );
}

function DropShadowsSection({ textOverlay, onUpdate }: TextDesignSectionProps) {
  const shadows = useMemo(() => textOverlay.dropShadows ?? [], [textOverlay.dropShadows]);

  const handleAdd = useCallback(() => {
    onUpdate({ ...textOverlay, dropShadows: [...shadows, { ...DEFAULT_DROP_SHADOW }] });
  }, [textOverlay, shadows, onUpdate]);

  const handleRemove = useCallback((index: number) => {
    onUpdate({ ...textOverlay, dropShadows: shadows.filter((_, i) => i !== index) });
  }, [textOverlay, shadows, onUpdate]);

  const handleChange = useCallback((index: number, changes: Partial<TextDropShadow>) => {
    const updated = shadows.map((s, i) => (i === index ? { ...s, ...changes } : s));
    onUpdate({ ...textOverlay, dropShadows: updated });
  }, [textOverlay, shadows, onUpdate]);

  return (
    <PanelSection title="Drop Shadows">
      <div className="flex flex-col gap-2">
        {shadows.map((shadow, i) => (
          <div key={`shadow-${i}`} className="flex flex-col gap-2 rounded-md bg-(--surface-1) p-2">
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={shadow.color}
                onChange={e => handleChange(i, { color: e.target.value })}
                className="size-7 shrink-0 cursor-pointer rounded-sm border border-(--border-default) bg-transparent"
                aria-label={`シャドウ ${i + 1} の色`}
              />
              <span className="flex-1 text-[10px] text-(--text-secondary)">
                Shadow
                {" "}
                {i + 1}
              </span>
              <button
                type="button"
                onClick={() => handleRemove(i)}
                className="shrink-0 rounded-sm p-1 text-(--text-muted) hover:bg-(--danger-muted) hover:text-(--danger)"
                aria-label={`シャドウ ${i + 1} を削除`}
              >
                <X className="size-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-[8px] text-(--text-muted) uppercase">X</span>
                <input
                  type="number"
                  value={shadow.offsetX}
                  onChange={e => handleChange(i, { offsetX: Number(e.target.value) })}
                  step={1}
                  className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-1.5 font-mono text-[10px] text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[8px] text-(--text-muted) uppercase">Y</span>
                <input
                  type="number"
                  value={shadow.offsetY}
                  onChange={e => handleChange(i, { offsetY: Number(e.target.value) })}
                  step={1}
                  className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-1.5 font-mono text-[10px] text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-[8px] text-(--text-muted) uppercase">Blur</span>
                <input
                  type="number"
                  value={shadow.blur}
                  onChange={e => handleChange(i, { blur: Math.max(0, Number(e.target.value)) })}
                  min={0}
                  step={1}
                  className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-1.5 font-mono text-[10px] text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                />
              </div>
            </div>
          </div>
        ))}
        <button
          type="button"
          onClick={handleAdd}
          className="flex items-center justify-center gap-1.5 rounded-md border border-dashed border-(--border-default) py-2 text-xs text-(--text-tertiary) transition-all hover:border-(--tertiary) hover:text-(--tertiary)"
        >
          <Plus className="size-3.5" />
          シャドウを追加
        </button>
      </div>
    </PanelSection>
  );
}

type InspectorPanelProps = {
  onClose: () => void
  selectedClipId: string | null
  clips: TimelineClip[]
  mediaMap: Record<string, MediaItem>
  tracks: Track[]
  onUpdateClip: (id: string, changes: Partial<TimelineClip>) => void
  onDeleteClip?: (id: string) => void
  onDuplicateClip?: (id: string) => void
  onSplitClip?: (id: string, time: number) => void
  currentTime?: number
};

export const InspectorPanel = memo(({
  onClose,
  selectedClipId,
  clips,
  mediaMap,
  tracks,
  onUpdateClip,
  onDeleteClip,
  onDuplicateClip,
  onSplitClip,
  currentTime,
}: InspectorPanelProps) => {
  const clip = clips.find(c => c.id === selectedClipId);
  const media = clip ? mediaMap[clip.mediaId] : null;
  const track = clip ? tracks.find(t => t.id === clip.trackId) : null;
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);

  const isTextClip = !!clip?.textOverlay;

  const speedPresets = [0.25, 0.5, 1, 1.5, 2, 4];

  const handleSpeedChange = useCallback(
    (speed: number) => {
      if (clip) {
        onUpdateClip(clip.id, { speed });
      }
    },
    [clip, onUpdateClip],
  );

  return (
    <PanelContainer>
      <PanelHeader title="Inspector" onClose={onClose} />

      <PanelContent>
        {!clip
          ? (
              <div className="flex flex-col items-center justify-center gap-3 py-20 opacity-50">
                <InfoIcon className="size-8 text-(--text-muted)" />
                <p className="text-xs text-(--text-tertiary)">Select a clip to view properties</p>
              </div>
            )
          : isTextClip
            ? (
                <>
                  {/* Text Clip Header */}
                  <div className="flex items-center gap-3 border-b border-(--border-default) pb-3">
                    <div className="flex size-10 items-center justify-center rounded-lg bg-(--tertiary-muted)">
                      <TypeIcon className="size-5 text-(--tertiary)" />
                    </div>
                    <div className="flex flex-col">
                      <h3 className="text-sm font-semibold text-(--text-primary)">Text Overlay</h3>
                      <span className="font-mono text-[10px] text-(--text-tertiary)">{clip.id}</span>
                    </div>
                  </div>

                  {/* Quick Actions for Text */}
                  <PanelDivider />
                  <PanelSection title="Quick Actions">
                    <div className="grid grid-cols-3 gap-2">
                      <ActionButton
                        icon={<Copy className="size-4" />}
                        label="Duplicate"
                        onClick={() => onDuplicateClip?.(clip.id)}
                        disabled={!onDuplicateClip}
                      />
                      <ActionButton
                        icon={<RotateCcw className="size-4" />}
                        label="Reset"
                        onClick={() =>
                          onUpdateClip(clip.id, {
                            textOverlay: {
                              ...clip.textOverlay!,
                              fontSize: 48,
                              fontWeight: 600,
                              color: "#ffffff",
                              backgroundColor: "#000000",
                              backgroundOpacity: 0,
                              position: { x: 50, y: 50 },
                              animation: "none",
                            },
                          })}
                      />
                      <ActionButton
                        icon={<Trash2 className="size-4" />}
                        label="Delete"
                        onClick={() => onDeleteClip?.(clip.id)}
                        variant="danger"
                        disabled={!onDeleteClip}
                      />
                    </div>
                  </PanelSection>

                  {/* Timing for Text */}
                  <PanelDivider />
                  <PanelSection title="Timing">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] text-(--text-muted) uppercase">Start</label>
                        <div className="relative">
                          <input
                            type="number"
                            value={clip.start.toFixed(2)}
                            onChange={e => onUpdateClip(clip.id, { start: Number(e.target.value) })}
                            min={0}
                            step={0.01}
                            className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-2 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                          />
                          <span className="absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-(--text-muted)">
                            s
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label className="text-[9px] text-(--text-muted) uppercase">Duration</label>
                        <div className="relative">
                          <input
                            type="number"
                            value={clip.duration.toFixed(2)}
                            onChange={e => onUpdateClip(clip.id, { duration: Number(e.target.value) })}
                            min={0.1}
                            step={0.01}
                            className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-2 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                          />
                          <span className="absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-(--text-muted)">
                            s
                          </span>
                        </div>
                      </div>
                    </div>
                  </PanelSection>

                  {/* Strokes Section */}
                  <PanelDivider />
                  <StrokesSection
                    textOverlay={clip.textOverlay!}
                    onUpdate={updated => onUpdateClip(clip.id, { textOverlay: updated })}
                  />

                  {/* Drop Shadows Section */}
                  <PanelDivider />
                  <DropShadowsSection
                    textOverlay={clip.textOverlay!}
                    onUpdate={updated => onUpdateClip(clip.id, { textOverlay: updated })}
                  />
                </>
              )
            : !media
                ? (
                    <div className="flex flex-col items-center justify-center gap-3 py-20 opacity-50">
                      <InfoIcon className="size-8 text-(--text-muted)" />
                      <p className="text-xs text-(--text-tertiary)">Media not found</p>
                    </div>
                  )
                : (
                    <>
                      {/* Media Identity with Preview */}
                      <div className="flex flex-col gap-3">
                        <div className="group relative aspect-video overflow-hidden rounded-lg border border-(--border-default) bg-black">
                          {media.type === "video"
                            ? (
                                <>
                                  <video
                                    src={media.url}
                                    className="size-full object-contain"
                                    loop
                                    muted
                                    playsInline
                                    ref={(el) => {
                                      if (el) {
                                        if (isPreviewPlaying)
                                          el.play();
                                        else el.pause();
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setIsPreviewPlaying(!isPreviewPlaying)}
                                    className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100"
                                  >
                                    {isPreviewPlaying
                                      ? (
                                          <PauseIcon className="size-10 text-white/80" />
                                        )
                                      : (
                                          <PlayIcon className="size-10 text-white/80" />
                                        )}
                                  </button>
                                </>
                              )
                            : (
                                <div className="flex size-full items-center justify-center">
                                  <MusicIcon className="size-12 text-(--text-muted)" />
                                </div>
                              )}
                        </div>
                        <div className="flex flex-col gap-1">
                          <h3 className="truncate text-sm font-semibold text-(--text-primary)" title={media.prompt}>
                            {media.prompt || "Untitled Clip"}
                          </h3>
                          <span className="font-mono text-[10px] text-(--text-tertiary)">{clip.id}</span>
                        </div>
                      </div>

                      {/* Quick Actions */}
                      <PanelSection title="Quick Actions">
                        <div className="grid grid-cols-5 gap-2">
                          <ActionButton
                            icon={<Scissors className="size-4" />}
                            label="Split"
                            onClick={() => onSplitClip?.(clip.id, clip.start + clip.duration / 2)}
                            disabled={!onSplitClip || clip.isLocked}
                          />
                          <ActionButton
                            icon={<Copy className="size-4" />}
                            label="Duplicate"
                            onClick={() => onDuplicateClip?.(clip.id)}
                            disabled={!onDuplicateClip}
                          />
                          <ActionButton
                            icon={clip.isLocked ? <UnlockIcon className="size-4" /> : <LockIcon className="size-4" />}
                            label={clip.isLocked ? "Unlock" : "Lock"}
                            onClick={() => onUpdateClip(clip.id, { isLocked: !clip.isLocked })}
                          />
                          <ActionButton
                            icon={<RotateCcw className="size-4" />}
                            label="Reset"
                            onClick={() =>
                              onUpdateClip(clip.id, {
                                volume: 1,
                                speed: 1,
                                offset: 0,
                                effects: undefined,
                                fadeIn: 0,
                                fadeOut: 0,
                                freezeAt: undefined,
                              })}
                            disabled={clip.isLocked}
                          />
                          <ActionButton
                            icon={<Trash2 className="size-4" />}
                            label="Delete"
                            onClick={() => onDeleteClip?.(clip.id)}
                            variant="danger"
                            disabled={!onDeleteClip || clip.isLocked}
                          />
                        </div>
                      </PanelSection>

                      <PanelDivider />

                      {/* Speed Control */}
                      <PanelSection
                        title="Speed"
                        badge={
                          clip.speed !== 1
                            ? (
                                <span className="rounded-sm bg-(--tertiary-muted) px-1.5 py-0.5 text-[9px] font-bold text-(--tertiary)">
                                  {clip.speed}
                                  x
                                </span>
                              )
                            : null
                        }
                      >
                        <div className="flex flex-wrap gap-1.5">
                          {speedPresets.map(speed => (
                            <button
                              key={speed}
                              type="button"
                              onClick={() => handleSpeedChange(speed)}
                              className={`rounded-sm px-3 py-1.5 text-xs font-medium transition-all ${
                                (clip.speed ?? 1) === speed
                                  ? "bg-(--tertiary) text-white"
                                  : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
                              }`}
                            >
                              {speed}
                              x
                            </button>
                          ))}
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <Zap className="size-3.5 text-(--text-tertiary)" />
                          <input
                            type="range"
                            min="0.1"
                            max="4"
                            step="0.1"
                            value={clip.speed ?? 1}
                            onChange={e => handleSpeedChange(Number.parseFloat(e.target.value))}
                            className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-(--tertiary) [&::-webkit-slider-thumb]:shadow-lg"
                          />
                          <span className="w-10 text-right font-mono text-xs text-(--text-secondary)">
                            {(clip.speed ?? 1).toFixed(1)}
                            x
                          </span>
                        </div>
                      </PanelSection>

                      {/* Freeze Frame (video only) */}
                      {media.type === "video" && (
                        <>
                          <PanelDivider />
                          <PanelSection
                            title="Freeze Frame"
                            badge={
                              clip.freezeAt != null
                                ? (
                                    <span className="rounded-sm bg-blue-500/20 px-1.5 py-0.5 text-[9px] font-bold text-blue-400">
                                      <Snowflake className="mr-0.5 inline size-2.5" />
                                      {clip.freezeAt.toFixed(2)}
                                      s
                                    </span>
                                  )
                                : null
                            }
                          >
                            <InfoCard className="flex flex-col gap-3">
                              <div className="flex items-center justify-between text-xs">
                                <div className="flex items-center gap-2 text-(--text-secondary)">
                                  <Snowflake className="size-3.5 text-(--text-tertiary)" />
                                  <span>Enable</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateClip(clip.id, {
                                      freezeAt: clip.freezeAt != null ? undefined : clip.offset,
                                    })}
                                  className={`relative h-5 w-9 rounded-full transition-colors ${
                                    clip.freezeAt != null
                                      ? "bg-blue-500"
                                      : "bg-(--surface-4)"
                                  }`}
                                  aria-label="Toggle freeze frame"
                                >
                                  <span
                                    className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white transition-transform ${
                                      clip.freezeAt != null ? "translate-x-4" : "translate-x-0"
                                    }`}
                                  />
                                </button>
                              </div>
                              {clip.freezeAt != null && (
                                <>
                                  <div className="flex items-center gap-2">
                                    <Snowflake className="size-3.5 text-(--text-tertiary)" />
                                    <input
                                      type="range"
                                      min={0}
                                      max={media.duration}
                                      step={0.01}
                                      value={clip.freezeAt}
                                      onChange={e => onUpdateClip(clip.id, { freezeAt: Number.parseFloat(e.target.value) })}
                                      className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-blue-400 [&::-webkit-slider-thumb]:shadow-lg"
                                    />
                                    <span className="w-12 text-right font-mono text-xs text-(--text-secondary)">
                                      {clip.freezeAt.toFixed(2)}
                                      s
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (currentTime == null)
                                        return;
                                      const freezeAt = Math.max(0, Math.min(
                                        currentTime - clip.start + clip.offset,
                                        media.duration,
                                      ));
                                      onUpdateClip(clip.id, { freezeAt });
                                    }}
                                    className="flex items-center justify-center gap-1.5 rounded-sm bg-(--hover-overlay) px-3 py-1.5 text-xs font-medium text-(--text-tertiary) transition-all hover:bg-(--active-overlay) hover:text-white"
                                  >
                                    <Camera className="size-3.5" />
                                    Freeze at playhead
                                  </button>
                                </>
                              )}
                            </InfoCard>
                          </PanelSection>
                        </>
                      )}

                      <PanelDivider />

                      {/* Audio */}
                      <PanelSection title="Audio">
                        <InfoCard className="flex flex-col gap-3">
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2 text-(--text-secondary)">
                              <VolumeIcon className="size-3.5 text-(--text-tertiary)" />
                              <span>Volume</span>
                            </div>
                            <span className="font-mono text-(--text-secondary)">
                              {Math.round((clip.volume ?? 1) * 100)}
                              %
                            </span>
                          </div>
                          <input
                            type="range"
                            min="0"
                            max="1"
                            step="0.01"
                            value={clip.volume ?? 1}
                            onChange={e => onUpdateClip(clip.id, { volume: Number.parseFloat(e.target.value) })}
                            className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                          />
                          <div className="flex gap-1.5">
                            {[0, 0.25, 0.5, 0.75, 1].map(vol => (
                              <button
                                key={vol}
                                type="button"
                                onClick={() => onUpdateClip(clip.id, { volume: vol })}
                                className={`flex-1 rounded-sm py-1 text-[10px] font-medium transition-all ${
                                  (clip.volume ?? 1) === vol
                                    ? "bg-white text-black"
                                    : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
                                }`}
                              >
                                {vol === 0 ? "Mute" : `${Math.round(vol * 100)}%`}
                              </button>
                            ))}
                          </div>

                          {/* Fade In/Out Controls */}
                          <div className="flex flex-col gap-2 border-t border-(--border-default) pt-2">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-(--text-tertiary)">Fade In</span>
                              <div className="flex items-center gap-2">
                                <input
                                  type="range"
                                  min="0"
                                  max={Math.min(clip.duration / 2, 3)}
                                  step="0.1"
                                  value={clip.fadeIn ?? 0}
                                  onChange={e => onUpdateClip(clip.id, { fadeIn: Number.parseFloat(e.target.value) })}
                                  className="h-1 w-20 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                                />
                                <span className="w-8 font-mono text-[10px] text-(--text-secondary)">
                                  {(clip.fadeIn ?? 0).toFixed(1)}
                                  s
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-(--text-tertiary)">Fade Out</span>
                              <div className="flex items-center gap-2">
                                <input
                                  type="range"
                                  min="0"
                                  max={Math.min(clip.duration / 2, 3)}
                                  step="0.1"
                                  value={clip.fadeOut ?? 0}
                                  onChange={e => onUpdateClip(clip.id, { fadeOut: Number.parseFloat(e.target.value) })}
                                  className="h-1 w-20 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                                />
                                <span className="w-8 font-mono text-[10px] text-(--text-secondary)">
                                  {(clip.fadeOut ?? 0).toFixed(1)}
                                  s
                                </span>
                              </div>
                            </div>
                            <div className="flex gap-1">
                              {[0, 0.5, 1, 2].map(val => (
                                <button
                                  key={val}
                                  type="button"
                                  onClick={() => onUpdateClip(clip.id, { fadeIn: val, fadeOut: val })}
                                  className={`flex-1 rounded-sm py-1 text-[9px] font-medium transition-all ${
                                    (clip.fadeIn ?? 0) === val && (clip.fadeOut ?? 0) === val
                                      ? "bg-white text-black"
                                      : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
                                  }`}
                                >
                                  {val === 0 ? "None" : `${val}s`}
                                </button>
                              ))}
                            </div>
                          </div>
                        </InfoCard>
                      </PanelSection>

                      <PanelDivider />

                      {/* Track & Media Info */}
                      <PanelSection title="Info" defaultOpen={false}>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="flex flex-col gap-1">
                            <label className="text-[9px] text-(--text-muted) uppercase">Track</label>
                            <div className="rounded-sm border border-(--border-default) bg-(--surface-2) p-2 text-xs text-(--text-secondary)">
                              {track?.name || clip.trackId}
                            </div>
                          </div>
                          <div className="flex flex-col gap-1">
                            <label className="text-[9px] text-(--text-muted) uppercase">Type</label>
                            <div className="flex items-center gap-2 rounded-sm border border-(--border-default) bg-(--surface-2) p-2 text-xs text-(--text-secondary)">
                              {media.type === "video"
                                ? (
                                    <FilmIcon className="size-3 text-(--tertiary)" />
                                  )
                                : (
                                    <MusicIcon className="size-3 text-(--success)" />
                                  )}
                              <span className="capitalize">{media.type}</span>
                            </div>
                          </div>
                        </div>
                        {media.type === "video" && media.resolution && (
                          <InfoCard className="mt-1 space-y-2">
                            <InfoRow label="Resolution" value={`${media.resolution.width} x ${media.resolution.height}`} />
                            <InfoRow label="Aspect" value={media.aspectRatio} />
                            <InfoRow label="Source Length" value={`${media.duration.toFixed(2)}s`} />
                          </InfoCard>
                        )}
                      </PanelSection>

                      {/* Transition Info */}
                      {clip.transition && clip.transition.type !== "none" && (
                        <>
                          <PanelDivider />
                          <PanelSection title="Transition">
                            <div className="flex items-center justify-between rounded-lg border border-(--tertiary)/30 bg-(--tertiary-muted) p-3">
                              <div className="flex flex-col">
                                <span className="text-xs font-medium text-(--tertiary) capitalize">
                                  {clip.transition.type.replace("-", " ")}
                                </span>
                                <span className="text-[10px] text-(--text-tertiary)">Applied to this clip</span>
                              </div>
                              <div className="font-mono text-xs text-(--tertiary)">
                                {clip.transition.duration}
                                s
                              </div>
                            </div>
                          </PanelSection>
                        </>
                      )}
                    </>
                  )}
      </PanelContent>
    </PanelContainer>
  );
});

InspectorPanel.displayName = "InspectorPanel";
