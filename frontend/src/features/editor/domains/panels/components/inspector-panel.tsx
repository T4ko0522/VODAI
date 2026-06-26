"use client";

import type { MediaItem, TextDropShadow, TextOverlayStyle, TextStroke, TimelineClip, Track } from "../../../types";
import { Camera, Copy, Crosshair, Plus, RotateCcw, Scissors, Snowflake, Trash2, X, Zap } from "lucide-react";
import { memo, useCallback, useId, useMemo, useRef, useState } from "react";
import { FilmIcon, InfoIcon, LockIcon, MusicIcon, PauseIcon, PlayIcon, TypeIcon, UnlockIcon, VolumeIcon } from "../../../shared/components/icons";
import { DEFAULT_ANIMATION, DEFAULT_DROP_SHADOW, DEFAULT_TEXT_STROKE } from "../../../types";
import {
  ActionButton,
  InfoCard,
  InfoRow,
  PanelContainer,
  PanelContent,
  PanelDivider,
  PanelSection,
} from "../primitives/panel-primitives";
import { BulkStyleConfirmDialog, isCustomized } from "./bulk-style-confirm";
import { DEFAULT_PRESETS } from "./text-presets";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEFAULT_STROKE = DEFAULT_TEXT_STROKE;

const COLOR_PRESETS = [
  "#ffffff",
  "#000000",
  "#ff0000",
  "#ff6600",
  "#ffcc00",
  "#00ff00",
  "#00ccff",
  "#0066ff",
  "#9933ff",
  "#ff33cc",
];

const SHADOW_PRESETS: Array<{ label: string, value: string }> = [
  { label: "なし", value: "none" },
  { label: "ドロップシャドウ", value: "2px 2px 4px rgba(0,0,0,0.8)" },
  { label: "グロー", value: "0 0 8px rgba(255,255,255,0.8)" },
  { label: "アウトライン", value: "1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000" },
  { label: "ネオン", value: "0 0 7px #fff, 0 0 10px #fff, 0 0 21px #fff, 0 0 42px #0fa, 0 0 82px #0fa" },
  { label: "強い影", value: "3px 3px 6px rgba(0,0,0,0.9)" },
];

const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2, 4] as const;

const CANVAS_W = 1920;
const CANVAS_H = 1080;

// ---------------------------------------------------------------------------
// Sub-components — テキストクリップ用
// ---------------------------------------------------------------------------

type TextDesignSectionProps = {
  textOverlay: TextOverlayStyle
  onUpdate: (updated: TextOverlayStyle) => void
};

function TextColorSection({ textOverlay, onUpdate }: TextDesignSectionProps) {
  return (
    <PanelSection title="テキスト色">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-1.5">
          {COLOR_PRESETS.map(color => (
            <button
              key={color}
              type="button"
              className={`size-6 rounded-full border-2 transition-transform hover:scale-110 ${textOverlay.color === color ? "border-(--accent-primary) ring-1 ring-(--accent-primary)/40" : "border-white/20"}`}
              style={{ backgroundColor: color }}
              onClick={() => onUpdate({ ...textOverlay, color })}
              aria-label={`テキスト色: ${color}`}
            />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={textOverlay.color}
            onChange={e => onUpdate({ ...textOverlay, color: e.target.value })}
            className="size-6 shrink-0 cursor-pointer rounded-sm border border-(--border-default) bg-transparent"
            aria-label="カスタムテキスト色"
          />
          <span className="font-mono text-[10px] text-(--text-muted)">{textOverlay.color}</span>
        </div>
      </div>
    </PanelSection>
  );
}

function BackgroundColorSection({ textOverlay, onUpdate }: TextDesignSectionProps) {
  return (
    <PanelSection title="背景色">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={textOverlay.backgroundColor}
            onChange={e => onUpdate({ ...textOverlay, backgroundColor: e.target.value })}
            className="size-6 shrink-0 cursor-pointer rounded-sm border border-(--border-default) bg-transparent"
            aria-label="背景色"
          />
          <input
            type="range"
            min={0}
            max={100}
            value={textOverlay.backgroundOpacity}
            onChange={e => onUpdate({ ...textOverlay, backgroundOpacity: Number(e.target.value) })}
            className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-lg"
          />
          <span className="w-10 text-right font-mono text-[10px] text-(--text-muted)">
            {textOverlay.backgroundOpacity}
            %
          </span>
        </div>
      </div>
    </PanelSection>
  );
}

function TextShadowSection({ textOverlay, onUpdate }: TextDesignSectionProps) {
  return (
    <PanelSection title="テキストシャドウ">
      <div className="flex flex-col gap-1">
        {SHADOW_PRESETS.map(preset => (
          <button
            key={preset.label}
            type="button"
            className={`rounded-sm px-2.5 py-1.5 text-left text-xs transition-colors ${
              (textOverlay.textShadow ?? "none") === preset.value
                ? "bg-(--accent-primary)/15 text-(--accent-primary)"
                : "text-(--text-secondary) hover:bg-(--hover-overlay)"
            }`}
            onClick={() => onUpdate({ ...textOverlay, textShadow: preset.value })}
          >
            {preset.label}
          </button>
        ))}
      </div>
    </PanelSection>
  );
}

function FontWeightSection({ textOverlay, onUpdate }: TextDesignSectionProps) {
  return (
    <PanelSection title="フォントの太さ">
      <div className="flex gap-1.5">
        {(["normal", "bold"] as const).map(w => (
          <button
            key={w}
            type="button"
            className={`flex-1 rounded-sm px-3 py-1.5 text-xs font-medium transition-colors ${
              textOverlay.fontWeight === w
                ? "bg-(--accent-primary)/15 text-(--accent-primary)"
                : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-(--text-secondary)"
            }`}
            style={{ fontWeight: w }}
            onClick={() => onUpdate({ ...textOverlay, fontWeight: w })}
          >
            {w === "normal" ? "標準" : "太字"}
          </button>
        ))}
      </div>
    </PanelSection>
  );
}

function FontSizeSection({ textOverlay, onUpdate }: TextDesignSectionProps) {
  const fontSize = textOverlay.fontSize;
  return (
    <PanelSection title="フォントサイズ">
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={12}
            max={200}
            step={1}
            value={fontSize}
            onChange={e => onUpdate({ ...textOverlay, fontSize: Number(e.target.value) })}
            className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-lg"
          />
          <div className="relative w-16 shrink-0">
            <input
              type="number"
              min={12}
              max={200}
              step={1}
              value={fontSize}
              onChange={e => onUpdate({ ...textOverlay, fontSize: Math.max(12, Math.min(200, Number(e.target.value))) })}
              className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) px-1.5 py-1 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
            />
            <span className="absolute top-1/2 right-1.5 -translate-y-1/2 text-[9px] text-(--text-muted)">px</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[24, 36, 48, 64, 72, 96].map(size => (
            <button
              key={size}
              type="button"
              onClick={() => onUpdate({ ...textOverlay, fontSize: size })}
              className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-all ${
                fontSize === size
                  ? "bg-(--tertiary) text-white"
                  : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
              }`}
            >
              {size}
              px
            </button>
          ))}
        </div>
      </div>
    </PanelSection>
  );
}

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
    <PanelSection title="アウトライン（フチ）">
      <div className="flex flex-col gap-2">
        {strokes.map((stroke, i) => (
          // 内容ベース key (index 単独だと並べ替え/削除時に React が状態を引き継いでしまう)
          // eslint-disable-next-line react/no-array-index-key -- 同一 stroke 重複時の安定 key 確保 (#22)
          <div key={`stroke-${i}-${stroke.color}-${stroke.width}`} className="flex flex-col gap-3 rounded-lg bg-(--surface-1) p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={stroke.color}
                  onChange={e => handleChange(i, { color: e.target.value })}
                  className="size-6 shrink-0 cursor-pointer rounded-sm border border-(--border-default) bg-transparent"
                  aria-label={`フチ ${i + 1} の色`}
                />
                <span className="text-[11px] font-medium text-(--text-secondary)">
                  フチ
                  {" "}
                  {i + 1}
                </span>
                <span className="font-mono text-[10px] text-(--text-muted)">{stroke.color}</span>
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
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[10px] text-(--text-muted)">太さ</span>
              <input
                type="range"
                min={1}
                max={20}
                step={1}
                value={stroke.width}
                onChange={e => handleChange(i, { width: Number(e.target.value) })}
                className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-lg"
              />
              <div className="relative w-14 shrink-0">
                <input
                  type="number"
                  min={1}
                  max={20}
                  step={1}
                  value={stroke.width}
                  onChange={e => handleChange(i, { width: Math.max(1, Math.min(20, Number(e.target.value))) })}
                  className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) px-1.5 py-1 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                />
                <span className="absolute top-1/2 right-1.5 -translate-y-1/2 text-[9px] text-(--text-muted)">px</span>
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
          フチを追加
        </button>
      </div>
    </PanelSection>
  );
}

const SHADOW_PAD_RADIUS = 40;
const SHADOW_MAX_OFFSET = 20;

function ShadowDirectionPad({
  offsetX,
  offsetY,
  onChange,
}: {
  offsetX: number
  offsetY: number
  onChange: (x: number, y: number) => void
}) {
  const padRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const toOffset = useCallback((clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el)
      return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = ((clientX - cx) / SHADOW_PAD_RADIUS) * SHADOW_MAX_OFFSET;
    let dy = ((clientY - cy) / SHADOW_PAD_RADIUS) * SHADOW_MAX_OFFSET;
    dx = Math.round(Math.max(-SHADOW_MAX_OFFSET, Math.min(SHADOW_MAX_OFFSET, dx)));
    dy = Math.round(Math.max(-SHADOW_MAX_OFFSET, Math.min(SHADOW_MAX_OFFSET, dy)));
    onChange(dx, dy);
  }, [onChange]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    toOffset(e.clientX, e.clientY);
  }, [toOffset]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!draggingRef.current)
      return;
    toOffset(e.clientX, e.clientY);
  }, [toOffset]);

  const handlePointerUp = useCallback(() => {
    draggingRef.current = false;
  }, []);

  const knobX = (offsetX / SHADOW_MAX_OFFSET) * SHADOW_PAD_RADIUS;
  const knobY = (offsetY / SHADOW_MAX_OFFSET) * SHADOW_PAD_RADIUS;

  return (
    <div className="flex items-center gap-3">
      <div
        ref={padRef}
        className="relative shrink-0 cursor-crosshair rounded-full border border-(--border-default) bg-(--surface-0)"
        style={{ width: SHADOW_PAD_RADIUS * 2 + 8, height: SHADOW_PAD_RADIUS * 2 + 8 }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        aria-label="シャドウ方向パッド"
      >
        {/* クロスヘアガイド */}
        <div className="absolute inset-x-1 top-1/2 h-px -translate-y-1/2 bg-white/8" />
        <div className="absolute inset-y-1 left-1/2 w-px -translate-x-1/2 bg-white/8" />
        {/* 中心点 */}
        <div className="absolute top-1/2 left-1/2 size-1.5 -translate-1/2 rounded-full bg-white/20" />
        {/* 方向線 */}
        {(offsetX !== 0 || offsetY !== 0) && (
          <svg
            className="pointer-events-none absolute inset-0"
            viewBox={`0 0 ${SHADOW_PAD_RADIUS * 2 + 8} ${SHADOW_PAD_RADIUS * 2 + 8}`}
          >
            <line
              x1={SHADOW_PAD_RADIUS + 4}
              y1={SHADOW_PAD_RADIUS + 4}
              x2={SHADOW_PAD_RADIUS + 4 + knobX}
              y2={SHADOW_PAD_RADIUS + 4 + knobY}
              stroke="var(--tertiary)"
              strokeWidth={1.5}
              strokeOpacity={0.5}
            />
          </svg>
        )}
        {/* ドラッグノブ */}
        <div
          className="absolute size-4 -translate-1/2 rounded-full border-2 border-(--tertiary) bg-white shadow-md transition-shadow hover:shadow-lg"
          style={{ left: SHADOW_PAD_RADIUS + 4 + knobX, top: SHADOW_PAD_RADIUS + 4 + knobY }}
        />
      </div>
      <div className="flex flex-col gap-1.5 text-[10px]">
        <div className="flex items-center gap-1">
          <span className="w-5 text-(--text-muted)">X</span>
          <span className="w-8 text-right font-mono text-(--text-secondary)">{offsetX}</span>
          <span className="text-(--text-muted)">px</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="w-5 text-(--text-muted)">Y</span>
          <span className="w-8 text-right font-mono text-(--text-secondary)">{offsetY}</span>
          <span className="text-(--text-muted)">px</span>
        </div>
      </div>
    </div>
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
    <PanelSection title="ドロップシャドウ">
      <div className="flex flex-col gap-2">
        {shadows.map((shadow, i) => (
          // eslint-disable-next-line react/no-array-index-key -- 同一 shadow 重複時の安定 key 確保 (#22)
          <div key={`shadow-${i}-${shadow.color}-${shadow.offsetX}-${shadow.offsetY}-${shadow.blur}`} className="flex flex-col gap-3 rounded-lg bg-(--surface-1) p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={shadow.color}
                  onChange={e => handleChange(i, { color: e.target.value })}
                  className="size-6 shrink-0 cursor-pointer rounded-sm border border-(--border-default) bg-transparent"
                  aria-label={`シャドウ ${i + 1} の色`}
                />
                <span className="text-[11px] font-medium text-(--text-secondary)">
                  シャドウ
                  {" "}
                  {i + 1}
                </span>
                <span className="font-mono text-[10px] text-(--text-muted)">{shadow.color}</span>
              </div>
              <button
                type="button"
                onClick={() => handleRemove(i)}
                className="shrink-0 rounded-sm p-1 text-(--text-muted) hover:bg-(--danger-muted) hover:text-(--danger)"
                aria-label={`シャドウ ${i + 1} を削除`}
              >
                <X className="size-3.5" />
              </button>
            </div>
            <ShadowDirectionPad
              offsetX={shadow.offsetX}
              offsetY={shadow.offsetY}
              onChange={(x, y) => handleChange(i, { offsetX: x, offsetY: y })}
            />
            <div className="flex items-center gap-2">
              <span className="shrink-0 text-[10px] text-(--text-muted)">ぼかし</span>
              <input
                type="range"
                min={0}
                max={20}
                step={1}
                value={shadow.blur}
                onChange={e => handleChange(i, { blur: Number(e.target.value) })}
                className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-lg"
              />
              <span className="w-8 text-right font-mono text-[10px] text-(--text-secondary)">
                {shadow.blur}
                px
              </span>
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

// ---------------------------------------------------------------------------
// Sub-components — 位置
// ---------------------------------------------------------------------------

type PositionSectionProps = {
  clip: TimelineClip
  onUpdateClip: (id: string, changes: Partial<TimelineClip>) => void
};

function PositionSection({ clip, onUpdateClip }: PositionSectionProps) {
  const [unit, setUnit] = useState<"%" | "px">("%");
  const pos = clip.textOverlay!.position;

  const updatePos = useCallback((axis: "x" | "y", raw: number) => {
    let pct: number;
    if (unit === "px") {
      const max = axis === "x" ? CANVAS_W : CANVAS_H;
      pct = Math.max(0, Math.min(100, (raw / max) * 100));
    }
    else {
      pct = Math.max(0, Math.min(100, raw));
    }
    onUpdateClip(clip.id, {
      textOverlay: {
        ...clip.textOverlay!,
        position: { ...pos, [axis]: Math.round(pct * 10) / 10 },
      },
    });
  }, [clip, pos, unit, onUpdateClip]);

  const displayVal = useCallback((pct: number, axis: "x" | "y") => {
    if (unit === "px") {
      const max = axis === "x" ? CANVAS_W : CANVAS_H;
      return Math.round(pct * max / 100);
    }
    return Math.round(pct * 10) / 10;
  }, [unit]);

  const getAxisRangeAttrs = useCallback(
    (axis: "x" | "y"): { min: number, max: number, step: number } => {
      if (unit === "px") {
        const max = axis === "x" ? CANVAS_W : CANVAS_H;
        return { min: 0, max, step: 1 };
      }
      return { min: 0, max: 100, step: 0.1 };
    },
    [unit],
  );

  const xInputId = useId();
  const yInputId = useId();

  return (
    <PanelSection title="位置">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-1 rounded-md bg-(--surface-1) p-0.5">
          {(["%", "px"] as const).map(u => (
            <button
              key={u}
              type="button"
              onClick={() => setUnit(u)}
              className={`flex-1 rounded-sm py-1 text-xs font-medium transition-all ${
                unit === u
                  ? "bg-(--tertiary) text-white"
                  : "text-(--text-tertiary) hover:text-(--text-secondary)"
              }`}
            >
              {u === "%" ? "パーセント (%)" : `ピクセル (${CANVAS_W}x${CANVAS_H})`}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor={xInputId} className="text-[10px] text-(--text-muted)">X（横）</label>
            <div className="relative">
              <input
                id={xInputId}
                type="number"
                value={displayVal(pos.x, "x")}
                onChange={e => updatePos("x", Number(e.target.value))}
                {...getAxisRangeAttrs("x")}
                className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-2 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
              />
              <span className="absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-(--text-muted)">{unit}</span>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={yInputId} className="text-[10px] text-(--text-muted)">Y（縦）</label>
            <div className="relative">
              <input
                id={yInputId}
                type="number"
                value={displayVal(pos.y, "y")}
                onChange={e => updatePos("y", Number(e.target.value))}
                {...getAxisRangeAttrs("y")}
                className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-2 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
              />
              <span className="absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-(--text-muted)">{unit}</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onUpdateClip(clip.id, {
            textOverlay: {
              ...clip.textOverlay!,
              position: { x: 50, y: 50 },
            },
          })}
          className="flex items-center justify-center gap-1.5 rounded-sm bg-(--hover-overlay) px-3 py-1.5 text-xs font-medium text-(--text-tertiary) transition-all hover:bg-(--active-overlay) hover:text-white"
        >
          <Crosshair className="size-3.5" />
          中央に配置
        </button>
      </div>
    </PanelSection>
  );
}

// ---------------------------------------------------------------------------
// Sub-component — アニメーション
// ---------------------------------------------------------------------------

const ENTER_ANIM_OPTIONS: Array<{ value: TextOverlayStyle["animation"]["enter"], label: string }> = [
  { value: "none", label: "なし" },
  { value: "fade-in", label: "フェードイン" },
  { value: "slide-up", label: "スライドアップ" },
  { value: "slide-down", label: "スライドダウン" },
  { value: "typewriter", label: "タイプライター" },
];

const EXIT_ANIM_OPTIONS: Array<{ value: TextOverlayStyle["animation"]["exit"], label: string }> = [
  { value: "none", label: "なし" },
  { value: "fade-out", label: "フェードアウト" },
  { value: "slide-up", label: "スライドアップ" },
  { value: "slide-down", label: "スライドダウン" },
];

const DURATION_SLIDER_CLASSES = "h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-(--tertiary) [&::-webkit-slider-thumb]:shadow-lg";

function AnimationSection({ textOverlay, onUpdate }: TextDesignSectionProps) {
  const anim = textOverlay.animation;

  const updateAnim = useCallback(
    (patch: Partial<TextOverlayStyle["animation"]>) =>
      onUpdate({ ...textOverlay, animation: { ...anim, ...patch } }),
    [textOverlay, anim, onUpdate],
  );

  return (
    <PanelSection title="アニメーション">
      <div className="flex flex-col gap-4">
        {/* Enter */}
        <div className="flex flex-col gap-2">
          <span className="text-[9px] font-bold text-(--text-muted) uppercase">開始</span>
          <div className="flex flex-wrap gap-1.5">
            {ENTER_ANIM_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => updateAnim({ enter: opt.value })}
                className={`rounded-sm px-3 py-1.5 text-xs font-medium transition-all ${
                  anim.enter === opt.value
                    ? "bg-(--tertiary) text-white"
                    : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {anim.enter !== "none" && (
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0.1}
                max={3.0}
                step={0.1}
                value={anim.enterDuration}
                onChange={e => updateAnim({ enterDuration: Number(e.target.value) })}
                className={DURATION_SLIDER_CLASSES}
              />
              <span className="w-12 text-right font-mono text-[10px] text-(--text-muted)">
                {anim.enterDuration.toFixed(1)}
                秒
              </span>
            </div>
          )}
        </div>

        {/* Exit */}
        <div className="flex flex-col gap-2">
          <span className="text-[9px] font-bold text-(--text-muted) uppercase">終了</span>
          <div className="flex flex-wrap gap-1.5">
            {EXIT_ANIM_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                onClick={() => updateAnim({ exit: opt.value })}
                className={`rounded-sm px-3 py-1.5 text-xs font-medium transition-all ${
                  anim.exit === opt.value
                    ? "bg-(--tertiary) text-white"
                    : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {anim.exit !== "none" && (
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0.1}
                max={3.0}
                step={0.1}
                value={anim.exitDuration}
                onChange={e => updateAnim({ exitDuration: Number(e.target.value) })}
                className={DURATION_SLIDER_CLASSES}
              />
              <span className="w-12 text-right font-mono text-[10px] text-(--text-muted)">
                {anim.exitDuration.toFixed(1)}
                秒
              </span>
            </div>
          )}
        </div>
      </div>
    </PanelSection>
  );
}

// ---------------------------------------------------------------------------
// Sub-components — メディアクリップ用
// ---------------------------------------------------------------------------

type ScaleSectionProps = {
  clip: TimelineClip
  onUpdateClip: (id: string, changes: Partial<TimelineClip>) => void
};

function ScaleSection({ clip, onUpdateClip }: ScaleSectionProps) {
  const scale = clip.scale ?? 100;
  return (
    <PanelSection
      title="スケール"
      badge={
        scale !== 100
          ? (
              <span className="rounded-sm bg-(--tertiary-muted) px-1.5 py-0.5 text-[9px] font-bold text-(--tertiary)">
                {scale}
                %
              </span>
            )
          : null
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={10}
            max={400}
            step={1}
            value={scale}
            onChange={e => onUpdateClip(clip.id, { scale: Number(e.target.value) })}
            disabled={!!clip.isLocked}
            className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-(--tertiary) [&::-webkit-slider-thumb]:shadow-lg"
          />
          <div className="relative w-16 shrink-0">
            <input
              type="number"
              min={10}
              max={400}
              step={1}
              value={scale}
              onChange={e => onUpdateClip(clip.id, { scale: Math.max(10, Math.min(400, Number(e.target.value))) })}
              disabled={!!clip.isLocked}
              className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) px-1.5 py-1 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
            />
            <span className="absolute top-1/2 right-1.5 -translate-y-1/2 text-[9px] text-(--text-muted)">%</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[50, 75, 100, 125, 150, 200].map(s => (
            <button
              key={s}
              type="button"
              onClick={() => onUpdateClip(clip.id, { scale: s })}
              disabled={!!clip.isLocked}
              className={`rounded-sm px-2.5 py-1 text-xs font-medium transition-all ${
                scale === s
                  ? "bg-(--tertiary) text-white"
                  : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
              } ${clip.isLocked ? "cursor-not-allowed opacity-40" : ""}`}
            >
              {s}
              %
            </button>
          ))}
        </div>
      </div>
    </PanelSection>
  );
}

// ---------------------------------------------------------------------------
// InspectorPanel
// ---------------------------------------------------------------------------

type InspectorPanelProps = {
  selectedClipId: string | null
  selectedClipIds?: string[]
  clips: TimelineClip[]
  mediaMap: Record<string, MediaItem>
  tracks: Track[]
  onUpdateClip: (id: string, changes: Partial<TimelineClip>) => void
  onDeleteClip?: (id: string) => void
  onDuplicateClip?: (id: string) => void
  onSplitClip?: (id: string, time: number) => void
  currentTime?: number
  onBulkUpdateClips?: (clipIds: string[], changes: Partial<TimelineClip>) => void
};

export const InspectorPanel = memo(({
  selectedClipId,
  selectedClipIds,
  clips,
  mediaMap,
  tracks,
  onUpdateClip,
  onDeleteClip,
  onDuplicateClip,
  onSplitClip,
  currentTime,
  onBulkUpdateClips,
}: InspectorPanelProps) => {
  const clip = clips.find(c => c.id === selectedClipId);
  const media = clip ? mediaMap[clip.mediaId] : null;
  const track = clip ? tracks.find(t => t.id === clip.trackId) : null;
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);

  // 一括スタイル適用
  const selectedTextClips = useMemo(() => {
    const ids = selectedClipIds ?? (selectedClipId ? [selectedClipId] : []);
    return ids.map(id => clips.find(c => c.id === id)).filter((c): c is TimelineClip => !!c?.textOverlay);
  }, [selectedClipIds, selectedClipId, clips]);
  const isMultiTextSelect = selectedTextClips.length > 1;
  const [bulkPresetId, setBulkPresetId] = useState<string>(DEFAULT_PRESETS[0]?.id ?? "");
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [bulkPendingPreset, setBulkPendingPreset] = useState<string | null>(null);

  const handleBulkApply = useCallback(() => {
    const preset = DEFAULT_PRESETS.find(p => p.id === bulkPresetId);
    if (!preset || !onBulkUpdateClips)
      return;
    const customizedCount = selectedTextClips.filter(c => isCustomized(c.textOverlay!, DEFAULT_PRESETS)).length;
    if (customizedCount > 0) {
      setBulkPendingPreset(preset.id);
      setBulkConfirmOpen(true);
    }
    else {
      onBulkUpdateClips(selectedTextClips.map(c => c.id), { textOverlay: preset.overlay as TextOverlayStyle });
    }
  }, [bulkPresetId, onBulkUpdateClips, selectedTextClips]);

  const handleBulkConfirm = useCallback(() => {
    const presetId = bulkPendingPreset ?? bulkPresetId;
    const preset = DEFAULT_PRESETS.find(p => p.id === presetId);
    setBulkConfirmOpen(false);
    setBulkPendingPreset(null);
    if (!preset || !onBulkUpdateClips)
      return;
    onBulkUpdateClips(selectedTextClips.map(c => c.id), { textOverlay: preset.overlay as TextOverlayStyle });
  }, [bulkPendingPreset, bulkPresetId, onBulkUpdateClips, selectedTextClips]);

  const handleBulkCancel = useCallback(() => {
    setBulkConfirmOpen(false);
    setBulkPendingPreset(null);
  }, []);

  const startInputId = useId();
  const durationInputId = useId();

  const isTextClip = !!clip?.textOverlay;
  const isLocked = !!clip?.isLocked || !!track?.isLocked;

  const handleSpeedChange = useCallback(
    (speed: number) => {
      if (clip) {
        onUpdateClip(clip.id, { speed });
      }
    },
    [clip, onUpdateClip],
  );

  const handleTextOverlayUpdate = useCallback(
    (updated: TextOverlayStyle) => {
      if (clip) {
        onUpdateClip(clip.id, { textOverlay: updated });
      }
    },
    [clip, onUpdateClip],
  );

  const bulkCustomizedCount = selectedTextClips.filter(c => isCustomized(c.textOverlay!, DEFAULT_PRESETS)).length;

  return (
    <PanelContainer>
      <BulkStyleConfirmDialog
        open={bulkConfirmOpen}
        customizedCount={bulkCustomizedCount}
        totalCount={selectedTextClips.length}
        onConfirm={handleBulkConfirm}
        onCancel={handleBulkCancel}
      />
      <PanelContent>
        {isMultiTextSelect
          ? (
              <>
                <div className="flex items-center gap-3 border-b border-(--border-default) pb-3">
                  <div className="flex size-10 items-center justify-center rounded-lg bg-(--tertiary-muted)">
                    <TypeIcon className="size-5 text-(--tertiary)" />
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <h3 className="truncate text-sm font-semibold text-(--text-primary)">
                      字幕クリップ
                      {" "}
                      {selectedTextClips.length}
                      {" "}
                      件選択中
                    </h3>
                    <span className="text-[10px] text-(--text-tertiary)">一括スタイル適用</span>
                  </div>
                </div>
                <PanelDivider />
                <PanelSection title="一括スタイル適用">
                  <div className="flex flex-col gap-3">
                    <select
                      value={bulkPresetId}
                      onChange={e => setBulkPresetId(e.target.value)}
                      className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) px-2 py-1.5 text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                      aria-label="プリセットを選択"
                    >
                      {DEFAULT_PRESETS.map(p => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleBulkApply}
                      disabled={!onBulkUpdateClips}
                      className="flex items-center justify-center gap-1.5 rounded-md bg-(--accent) px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-(--accent-hover) disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      選択した
                      {" "}
                      {selectedTextClips.length}
                      {" "}
                      件にスタイルを適用
                    </button>
                  </div>
                </PanelSection>
              </>
            )
          : !clip
              ? (
                  <div className="flex flex-col items-center justify-center gap-3 py-20 opacity-50">
                    <InfoIcon className="size-8 text-(--text-muted)" />
                    <p className="text-xs text-(--text-tertiary)">クリップを選択してプロパティを表示</p>
                  </div>
                )
              : isTextClip
                ? (
                    <>
                      {/* テキストクリップ ヘッダー */}
                      <div className="flex items-center gap-3 border-b border-(--border-default) pb-3">
                        <div className="flex size-10 items-center justify-center rounded-lg bg-(--tertiary-muted)">
                          <TypeIcon className="size-5 text-(--tertiary)" />
                        </div>
                        <div className="flex min-w-0 flex-col">
                          <h3 className="truncate text-sm font-semibold text-(--text-primary)">
                            {clip.textOverlay?.text || "テキスト"}
                          </h3>
                          <span className="font-mono text-[10px] text-(--text-tertiary)">{clip.id}</span>
                        </div>
                      </div>

                      {/* アクション */}
                      <PanelDivider />
                      <PanelSection title="アクション">
                        <div className="grid grid-cols-3 gap-2">
                          <ActionButton
                            icon={<Copy className="size-4" />}
                            label="複製"
                            onClick={() => onDuplicateClip?.(clip.id)}
                            disabled={!onDuplicateClip}
                          />
                          <ActionButton
                            icon={<RotateCcw className="size-4" />}
                            label="リセット"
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
                                  animation: DEFAULT_ANIMATION,
                                  textShadow: undefined,
                                },
                              })}
                          />
                          <ActionButton
                            icon={<Trash2 className="size-4" />}
                            label="削除"
                            onClick={() => onDeleteClip?.(clip.id)}
                            variant="danger"
                            disabled={!onDeleteClip}
                          />
                        </div>
                      </PanelSection>

                      {/* タイミング */}
                      <PanelDivider />
                      <PanelSection title="タイミング">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="flex flex-col gap-1">
                            <label htmlFor={startInputId} className="text-[9px] text-(--text-muted) uppercase">開始</label>
                            <div className="relative">
                              <input
                                id={startInputId}
                                type="number"
                                value={clip.start.toFixed(2)}
                                onChange={e => onUpdateClip(clip.id, { start: Number(e.target.value) })}
                                min={0}
                                step={0.01}
                                className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-2 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                              />
                              <span className="absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-(--text-muted)">秒</span>
                            </div>
                          </div>
                          <div className="flex flex-col gap-1">
                            <label htmlFor={durationInputId} className="text-[9px] text-(--text-muted) uppercase">長さ</label>
                            <div className="relative">
                              <input
                                id={durationInputId}
                                type="number"
                                value={clip.duration.toFixed(2)}
                                onChange={e => onUpdateClip(clip.id, { duration: Number(e.target.value) })}
                                min={0.1}
                                step={0.01}
                                className="w-full rounded-sm border border-(--border-default) bg-(--surface-0) p-2 pr-6 font-mono text-xs text-(--text-secondary) focus:border-(--tertiary)/50 focus:ring-1 focus:ring-(--focus-ring) focus:outline-none"
                              />
                              <span className="absolute top-1/2 right-2 -translate-y-1/2 text-[10px] text-(--text-muted)">秒</span>
                            </div>
                          </div>
                        </div>
                      </PanelSection>

                      {/* フォントサイズ */}
                      <PanelDivider />
                      <FontSizeSection textOverlay={clip.textOverlay!} onUpdate={handleTextOverlayUpdate} />

                      {/* テキスト色 */}
                      <PanelDivider />
                      <TextColorSection textOverlay={clip.textOverlay!} onUpdate={handleTextOverlayUpdate} />

                      {/* 背景色 */}
                      <PanelDivider />
                      <BackgroundColorSection textOverlay={clip.textOverlay!} onUpdate={handleTextOverlayUpdate} />

                      {/* フォント太さ */}
                      <PanelDivider />
                      <FontWeightSection textOverlay={clip.textOverlay!} onUpdate={handleTextOverlayUpdate} />

                      {/* テキストシャドウ */}
                      <PanelDivider />
                      <TextShadowSection textOverlay={clip.textOverlay!} onUpdate={handleTextOverlayUpdate} />

                      {/* 位置 */}
                      <PanelDivider />
                      <PositionSection clip={clip} onUpdateClip={onUpdateClip} />

                      {/* アウトライン（フチ） */}
                      <PanelDivider />
                      <StrokesSection textOverlay={clip.textOverlay!} onUpdate={handleTextOverlayUpdate} />

                      {/* ドロップシャドウ */}
                      <PanelDivider />
                      <DropShadowsSection textOverlay={clip.textOverlay!} onUpdate={handleTextOverlayUpdate} />

                      {/* アニメーション */}
                      <PanelDivider />
                      <AnimationSection textOverlay={clip.textOverlay!} onUpdate={handleTextOverlayUpdate} />
                    </>
                  )
                : !media
                    ? (
                        <div className="flex flex-col items-center justify-center gap-3 py-20 opacity-50">
                          <InfoIcon className="size-8 text-(--text-muted)" />
                          <p className="text-xs text-(--text-tertiary)">メディアが見つかりません</p>
                        </div>
                      )
                    : (
                        <>
                          {/* メディア プレビュー */}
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
                                        aria-label={isPreviewPlaying ? "プレビューを一時停止" : "プレビューを再生"}
                                        className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100"
                                      >
                                        {isPreviewPlaying
                                          ? <PauseIcon className="size-10 text-white/80" />
                                          : <PlayIcon className="size-10 text-white/80" />}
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
                                {media.prompt || "無題のクリップ"}
                              </h3>
                              <span className="font-mono text-[10px] text-(--text-tertiary)">{clip.id}</span>
                            </div>
                          </div>

                          {/* アクション */}
                          <PanelSection title="アクション">
                            <div className="grid grid-cols-5 gap-2">
                              <ActionButton
                                icon={<Scissors className="size-4" />}
                                label="カット"
                                onClick={() => onSplitClip?.(clip.id, clip.start + clip.duration / 2)}
                                disabled={!onSplitClip || isLocked}
                              />
                              <ActionButton
                                icon={<Copy className="size-4" />}
                                label="複製"
                                onClick={() => onDuplicateClip?.(clip.id)}
                                disabled={!onDuplicateClip}
                              />
                              <ActionButton
                                icon={isLocked ? <UnlockIcon className="size-4" /> : <LockIcon className="size-4" />}
                                label={isLocked ? "解除" : "ロック"}
                                onClick={() => onUpdateClip(clip.id, { isLocked: !clip.isLocked })}
                              />
                              <ActionButton
                                icon={<RotateCcw className="size-4" />}
                                label="リセット"
                                onClick={() =>
                                  onUpdateClip(clip.id, {
                                    volume: 1,
                                    speed: 1,
                                    offset: 0,
                                    scale: 100,
                                    effects: undefined,
                                    fadeIn: 0,
                                    fadeOut: 0,
                                    freezeAt: undefined,
                                  })}
                                disabled={isLocked}
                              />
                              <ActionButton
                                icon={<Trash2 className="size-4" />}
                                label="削除"
                                onClick={() => onDeleteClip?.(clip.id)}
                                variant="danger"
                                disabled={!onDeleteClip || isLocked}
                              />
                            </div>
                          </PanelSection>

                          <PanelDivider />

                          {/* 速度 */}
                          <PanelSection
                            title="速度"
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
                              {SPEED_PRESETS.map(speed => (
                                <button
                                  key={speed}
                                  type="button"
                                  onClick={() => handleSpeedChange(speed)}
                                  disabled={isLocked}
                                  className={`rounded-sm px-3 py-1.5 text-xs font-medium transition-all ${
                                    (clip.speed ?? 1) === speed
                                      ? "bg-(--tertiary) text-white"
                                      : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
                                  } ${isLocked ? "cursor-not-allowed opacity-40" : ""}`}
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
                                disabled={isLocked}
                                className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-(--tertiary) [&::-webkit-slider-thumb]:shadow-lg"
                              />
                              <span className="w-10 text-right font-mono text-xs text-(--text-secondary)">
                                {(clip.speed ?? 1).toFixed(1)}
                                x
                              </span>
                            </div>
                          </PanelSection>

                          {/* スケール (動画・画像のみ) */}
                          {(media.type === "video" || media.type === "image") && (
                            <>
                              <PanelDivider />
                              <ScaleSection clip={clip} onUpdateClip={onUpdateClip} />
                            </>
                          )}

                          {/* フリーズフレーム (動画のみ) */}
                          {media.type === "video" && (
                            <>
                              <PanelDivider />
                              <PanelSection
                                title="フリーズフレーム"
                                badge={
                                  clip.freezeAt != null
                                    ? (
                                        <span className="rounded-sm bg-blue-500/20 px-1.5 py-0.5 text-[9px] font-bold text-blue-400">
                                          <Snowflake className="mr-0.5 inline size-2.5" />
                                          {clip.freezeAt.toFixed(2)}
                                          秒
                                        </span>
                                      )
                                    : null
                                }
                              >
                                <InfoCard className="flex flex-col gap-3">
                                  <div className="flex items-center justify-between text-xs">
                                    <div className="flex items-center gap-2 text-(--text-secondary)">
                                      <Snowflake className="size-3.5 text-(--text-tertiary)" />
                                      <span>有効化</span>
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
                                          秒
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
                                        再生位置でフリーズ
                                      </button>
                                    </>
                                  )}
                                </InfoCard>
                              </PanelSection>
                            </>
                          )}

                          <PanelDivider />

                          {/* 音声 */}
                          <PanelSection title="音声">
                            <InfoCard className="flex flex-col gap-3">
                              <div className="flex items-center justify-between text-xs">
                                <div className="flex items-center gap-2 text-(--text-secondary)">
                                  <VolumeIcon className="size-3.5 text-(--text-tertiary)" />
                                  <span>音量</span>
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
                                disabled={isLocked}
                                className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                              />
                              <div className="flex gap-1.5">
                                {[0, 0.25, 0.5, 0.75, 1].map(vol => (
                                  <button
                                    key={vol}
                                    type="button"
                                    onClick={() => onUpdateClip(clip.id, { volume: vol })}
                                    disabled={isLocked}
                                    className={`flex-1 rounded-sm py-1 text-[10px] font-medium transition-all ${
                                      (clip.volume ?? 1) === vol
                                        ? "bg-white text-black"
                                        : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
                                    } ${isLocked ? "cursor-not-allowed opacity-40" : ""}`}
                                  >
                                    {vol === 0 ? "ミュート" : `${Math.round(vol * 100)}%`}
                                  </button>
                                ))}
                              </div>

                              {/* フェード */}
                              <div className="flex flex-col gap-2 border-t border-(--border-default) pt-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] text-(--text-tertiary)">フェードイン</span>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="range"
                                      min="0"
                                      max={Math.min(clip.duration / 2, 3)}
                                      step="0.1"
                                      value={clip.fadeIn ?? 0}
                                      onChange={e => onUpdateClip(clip.id, { fadeIn: Number.parseFloat(e.target.value) })}
                                      disabled={isLocked}
                                      className="h-1 w-20 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                                    />
                                    <span className="w-8 font-mono text-[10px] text-(--text-secondary)">
                                      {(clip.fadeIn ?? 0).toFixed(1)}
                                      秒
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] text-(--text-tertiary)">フェードアウト</span>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="range"
                                      min="0"
                                      max={Math.min(clip.duration / 2, 3)}
                                      step="0.1"
                                      value={clip.fadeOut ?? 0}
                                      onChange={e => onUpdateClip(clip.id, { fadeOut: Number.parseFloat(e.target.value) })}
                                      disabled={isLocked}
                                      className="h-1 w-20 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                                    />
                                    <span className="w-8 font-mono text-[10px] text-(--text-secondary)">
                                      {(clip.fadeOut ?? 0).toFixed(1)}
                                      秒
                                    </span>
                                  </div>
                                </div>
                                <div className="flex gap-1">
                                  {[0, 0.5, 1, 2].map(val => (
                                    <button
                                      key={val}
                                      type="button"
                                      onClick={() => onUpdateClip(clip.id, { fadeIn: val, fadeOut: val })}
                                      disabled={isLocked}
                                      className={`flex-1 rounded-sm py-1 text-[9px] font-medium transition-all ${
                                        (clip.fadeIn ?? 0) === val && (clip.fadeOut ?? 0) === val
                                          ? "bg-white text-black"
                                          : "bg-(--hover-overlay) text-(--text-tertiary) hover:bg-(--active-overlay) hover:text-white"
                                      } ${isLocked ? "cursor-not-allowed opacity-40" : ""}`}
                                    >
                                      {val === 0 ? "なし" : `${val}秒`}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {/* エフェクト (ClipEffects 6 種) */}
                              <div className="flex flex-col gap-2 border-t border-(--border-default) pt-2">
                                {(
                                  [
                                    { key: "brightness" as const, label: "明るさ", min: -100, max: 100, step: 1 },
                                    { key: "contrast" as const, label: "コントラスト", min: -100, max: 100, step: 1 },
                                    { key: "saturation" as const, label: "彩度", min: -100, max: 100, step: 1 },
                                    { key: "hue" as const, label: "色相", min: -180, max: 180, step: 1 },
                                    { key: "blur" as const, label: "ぼかし", min: 0, max: 20, step: 0.5 },
                                    { key: "grayscale" as const, label: "グレースケール", min: 0, max: 100, step: 1 },
                                  ] as const
                                ).map(({ key, label, min, max, step }) => (
                                  <div key={key} className="flex items-center justify-between">
                                    <span className="w-24 shrink-0 text-[10px] text-(--text-tertiary)">{label}</span>
                                    <div className="flex flex-1 items-center gap-2">
                                      <input
                                        type="range"
                                        min={min}
                                        max={max}
                                        step={step}
                                        value={clip.effects?.[key] ?? 0}
                                        onChange={e =>
                                          onUpdateClip(clip.id, {
                                            effects: { brightness: 0, contrast: 0, saturation: 0, hue: 0, blur: 0, grayscale: 0, ...clip.effects, [key]: Number.parseFloat(e.target.value) },
                                          })}
                                        disabled={isLocked}
                                        className="h-1 flex-1 cursor-pointer appearance-none rounded-lg bg-(--surface-4) [&::-webkit-slider-thumb]:size-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
                                      />
                                      <span className="w-8 text-right font-mono text-[10px] text-(--text-secondary)">
                                        {clip.effects?.[key] ?? 0}
                                      </span>
                                      {(clip.effects?.[key] ?? 0) !== 0 && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onUpdateClip(clip.id, {
                                              effects: { brightness: 0, contrast: 0, saturation: 0, hue: 0, blur: 0, grayscale: 0, ...clip.effects, [key]: 0 },
                                            })}
                                          disabled={isLocked}
                                          aria-label={`${label}をリセット`}
                                          className="text-[9px] text-(--text-tertiary) hover:text-white"
                                        >
                                          ↺
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </InfoCard>
                          </PanelSection>

                          <PanelDivider />

                          {/* 情報 */}
                          <PanelSection title="情報" defaultOpen={false}>
                            <div className="grid grid-cols-2 gap-3">
                              <div className="flex flex-col gap-1">
                                <span className="text-[9px] text-(--text-muted) uppercase">トラック</span>
                                <div className="rounded-sm border border-(--border-default) bg-(--surface-2) p-2 text-xs text-(--text-secondary)">
                                  {track?.name || clip.trackId}
                                </div>
                              </div>
                              <div className="flex flex-col gap-1">
                                <span className="text-[9px] text-(--text-muted) uppercase">種類</span>
                                <div className="flex items-center gap-2 rounded-sm border border-(--border-default) bg-(--surface-2) p-2 text-xs text-(--text-secondary)">
                                  {media.type === "video"
                                    ? <FilmIcon className="size-3 text-(--tertiary)" />
                                    : <MusicIcon className="size-3 text-(--success)" />}
                                  <span className="capitalize">{media.type === "video" ? "動画" : "音声"}</span>
                                </div>
                              </div>
                            </div>
                            {media.type === "video" && media.resolution && (
                              <InfoCard className="mt-1 space-y-2">
                                <InfoRow label="解像度" value={`${media.resolution.width} x ${media.resolution.height}`} />
                                <InfoRow label="アスペクト比" value={media.aspectRatio} />
                                <InfoRow label="元の長さ" value={`${media.duration.toFixed(2)}秒`} />
                              </InfoCard>
                            )}
                          </PanelSection>

                          {/* トランジション */}
                          {clip.transition && clip.transition.type !== "none" && (
                            <>
                              <PanelDivider />
                              <PanelSection title="トランジション">
                                <div className="flex items-center justify-between rounded-lg border border-(--tertiary)/30 bg-(--tertiary-muted) p-3">
                                  <div className="flex flex-col">
                                    <span className="text-xs font-medium text-(--tertiary) capitalize">
                                      {clip.transition.type.replace("-", " ")}
                                    </span>
                                    <span className="text-[10px] text-(--text-tertiary)">このクリップに適用中</span>
                                  </div>
                                  <div className="font-mono text-xs text-(--tertiary)">
                                    {clip.transition.duration}
                                    秒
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
