"use client";
import type { ClipEffects, TimelineClip } from "../types";
import { RotateCcw } from "lucide-react";
import { memo, useCallback } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

type EffectsPanelProps = {
  clip: TimelineClip | null
  onUpdateClip: (id: string, changes: Partial<TimelineClip>) => void
};

const DEFAULT_EFFECTS: ClipEffects = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  blur: 0,
  opacity: 100,
};

const EffectSlider = memo(({
  label,
  value,
  min,
  max,
  defaultValue,
  unit = "",
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  defaultValue: number
  unit?: string
  onChange: (value: number) => void
}) => {
  const percentage = ((value - min) / (max - min)) * 100;
  const isModified = value !== defaultValue;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-medium text-(--text-secondary) uppercase">{label}</span>
        <span className={`font-mono text-[10px] ${isModified ? "text-(--tertiary)" : "text-(--text-muted)"}`}>
          {value > 0 && min < 0 ? "+" : ""}
          {value}
          {unit}
        </span>
      </div>
      <div className="relative">
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={e => onChange(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-(--border-default)
            [&::-webkit-slider-thumb]:size-3

            [&::-webkit-slider-thumb]:cursor-grab
            [&::-webkit-slider-thumb]:appearance-none
            [&::-webkit-slider-thumb]:rounded-full
            [&::-webkit-slider-thumb]:bg-white
            [&::-webkit-slider-thumb]:shadow-lg
            [&::-webkit-slider-thumb]:transition-colors
            [&::-webkit-slider-thumb]:hover:bg-(--tertiary)
            [&::-webkit-slider-thumb]:active:cursor-grabbing"
          style={{
            background: `linear-gradient(to right, var(--tertiary) 0%, var(--tertiary) ${percentage}%, rgba(255,255,255,0.06) ${percentage}%, rgba(255,255,255,0.06) 100%)`,
          }}
        />
        {/* Center marker for bipolar sliders */}
        {min < 0 && (
          <div
            className="pointer-events-none absolute top-1/2 h-3 w-0.5 -translate-y-1/2 bg-(--border-emphasis)"
            style={{ left: `${((0 - min) / (max - min)) * 100}%` }}
          />
        )}
      </div>
    </div>
  );
});

export const EffectsPanel = memo<EffectsPanelProps>(({ clip, onUpdateClip }) => {
  const effects = clip?.effects || DEFAULT_EFFECTS;

  const updateEffect = useCallback(
    (key: keyof ClipEffects, value: number) => {
      if (!clip)
        return;
      onUpdateClip(clip.id, {
        effects: {
          ...DEFAULT_EFFECTS,
          ...clip.effects,
          [key]: value,
        },
      });
    },
    [clip, onUpdateClip],
  );

  const resetEffects = useCallback(() => {
    if (!clip)
      return;
    onUpdateClip(clip.id, { effects: undefined });
  }, [clip, onUpdateClip]);

  const hasModifications
    = clip?.effects
      && Object.entries(clip.effects).some(([key, value]) => value !== DEFAULT_EFFECTS[key as keyof ClipEffects]);

  if (!clip) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-12 opacity-50">
        <p className="text-xs text-(--text-secondary)">Select a video clip to adjust effects</p>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex flex-col gap-4">
        {/* Header with reset */}
        <div className="flex items-center justify-between">
          <h3 className="text-[10px] font-bold tracking-widest text-(--text-tertiary) uppercase">
            Color & Effects
          </h3>
          {hasModifications && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={resetEffects}
                  className="rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-(--hover-overlay) hover:text-white"
                >
                  <RotateCcw className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="left" className="text-xs">
                Reset all effects
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        {/* Color Adjustments */}
        <div className="flex flex-col gap-4 rounded-lg border border-(--border-default) bg-(--surface-3) p-3">
          <span className="text-[9px] font-bold text-(--text-muted) uppercase">Color</span>

          <EffectSlider
            label="Brightness"
            value={effects.brightness}
            min={-100}
            max={100}
            defaultValue={0}
            onChange={v => updateEffect("brightness", v)}
          />

          <EffectSlider
            label="Contrast"
            value={effects.contrast}
            min={-100}
            max={100}
            defaultValue={0}
            onChange={v => updateEffect("contrast", v)}
          />

          <EffectSlider
            label="Saturation"
            value={effects.saturation}
            min={-100}
            max={100}
            defaultValue={0}
            onChange={v => updateEffect("saturation", v)}
          />

          <EffectSlider
            label="Hue Rotate"
            value={effects.hue}
            min={-180}
            max={180}
            defaultValue={0}
            unit="°"
            onChange={v => updateEffect("hue", v)}
          />
        </div>

        {/* Effects */}
        <div className="flex flex-col gap-4 rounded-lg border border-(--border-default) bg-(--surface-3) p-3">
          <span className="text-[9px] font-bold text-(--text-muted) uppercase">Effects</span>

          <EffectSlider
            label="Opacity"
            value={effects.opacity}
            min={0}
            max={100}
            defaultValue={100}
            unit="%"
            onChange={v => updateEffect("opacity", v)}
          />

          <EffectSlider
            label="Blur"
            value={effects.blur}
            min={0}
            max={20}
            defaultValue={0}
            unit="px"
            onChange={v => updateEffect("blur", v)}
          />
        </div>

        {/* Quick Presets */}
        <div className="flex flex-col gap-2">
          <span className="text-[9px] font-bold text-(--text-muted) uppercase">Presets</span>
          <div className="grid grid-cols-3 gap-2">
            {[
              { name: "Vivid", effects: { saturation: 30, contrast: 15 } },
              { name: "Muted", effects: { saturation: -30, contrast: -10 } },
              { name: "B&W", effects: { saturation: -100 } },
              { name: "Warm", effects: { hue: 15, saturation: 10 } },
              { name: "Cool", effects: { hue: -15, saturation: 10 } },
              { name: "Faded", effects: { contrast: -20, brightness: 10 } },
            ].map(preset => (
              <button
                key={preset.name}
                onClick={() => {
                  if (!clip)
                    return;
                  onUpdateClip(clip.id, {
                    effects: {
                      ...DEFAULT_EFFECTS,
                      ...preset.effects,
                    },
                  });
                }}
                className="rounded-lg border border-(--border-default) bg-(--hover-overlay) px-3 py-2 text-[10px] font-medium text-(--text-tertiary) transition-all hover:border-(--border-strong) hover:bg-(--active-overlay) hover:text-white"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </TooltipProvider>
  );
});

EffectsPanel.displayName = "EffectsPanel";
