"use client";

import type { AnimationConfig, TextOverlayStyle } from "../../../types";
import { memo, useCallback } from "react";
import { PlusIcon } from "../../../shared/components/icons";

const A = (enter: AnimationConfig["enter"], exit: AnimationConfig["exit"] = "none", d = 0.5): AnimationConfig =>
  ({ enter, enterDuration: d, exit, exitDuration: d });

export type TextPreset = {
  id: string
  label: string
  overlay: Partial<TextOverlayStyle>
};

type PanelPresetsProps = {
  presets?: TextPreset[]
  onAddToTimeline: (preset: TextPreset) => void
};

const DEFAULT_PRESETS: TextPreset[] = [
  {
    id: "title",
    label: "タイトル",
    overlay: {
      text: "タイトル",
      fontSize: 72,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      textAlign: "center",
      position: { x: 50, y: 50 },
      animation: A("fade-in"),
    },
  },
  {
    id: "caption",
    label: "キャプション",
    overlay: {
      text: "キャプション",
      fontSize: 36,
      fontFamily: "Inter, sans-serif",
      fontWeight: "normal",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 60,
      textAlign: "center",
      position: { x: 50, y: 85 },
      animation: A("slide-up"),
    },
  },
  {
    id: "subtitle",
    label: "字幕",
    overlay: {
      text: "字幕テキスト",
      fontSize: 28,
      fontFamily: "Inter, sans-serif",
      fontWeight: "normal",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 70,
      textAlign: "center",
      position: { x: 50, y: 90 },
      animation: A("fade-in", "fade-out"),
    },
  },
  {
    id: "credit",
    label: "クレジット",
    overlay: {
      text: "Credit",
      fontSize: 24,
      fontFamily: "Georgia, serif",
      fontWeight: "normal",
      color: "#cccccc",
      textAlign: "center",
      position: { x: 50, y: 95 },
      animation: A("fade-in", "fade-out"),
    },
  },
  {
    id: "outlined",
    label: "白文字 + 黒フチ",
    overlay: {
      text: "テロップ",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      textAlign: "center",
      position: { x: 50, y: 80 },
      animation: A("none"),
      strokes: [{ color: "#000000", width: 4 }],
    },
  },
  {
    id: "outlined-shadow",
    label: "赤文字 + 白フチ + 黒シャドウ",
    overlay: {
      text: "テロップ",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ff3333",
      textAlign: "center",
      position: { x: 50, y: 80 },
      animation: A("none"),
      strokes: [{ color: "#ffffff", width: 4 }],
      dropShadows: [{ color: "#000000", offsetX: 3, offsetY: 3, blur: 2 }],
    },
  },
  {
    id: "multi-stroke",
    label: "多重フチ",
    overlay: {
      text: "テロップ",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      textAlign: "center",
      position: { x: 50, y: 80 },
      animation: A("none"),
      strokes: [
        { color: "#000000", width: 8 },
        { color: "#ff6600", width: 4 },
      ],
    },
  },
];

export const PanelPresets = memo(({
  presets = DEFAULT_PRESETS,
  onAddToTimeline,
}: PanelPresetsProps) => {
  // 明示的な空配列はそのまま尊重する (DEFAULT_PRESETS にフォールバックしない)
  const list = presets;

  const handleAddPreset = useCallback(
    (preset: TextPreset) => {
      onAddToTimeline(preset);
    },
    [onAddToTimeline],
  );

  return (
    <div className="relative flex h-full flex-col">
      <div className="flex shrink-0 items-center justify-center border-b border-(--border-default) p-3">
        <span className="text-xs font-bold tracking-widest text-(--text-tertiary) uppercase">
          プリセット
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        <div className="grid grid-cols-1 gap-1.5">
          {list.map(preset => (
            <button
              key={preset.id}
              type="button"
              draggable
              title={preset.label}
              onDragStart={(e) => {
                e.dataTransfer.setData("application/vnd.vodai.text-preset", JSON.stringify(preset.overlay));
                e.dataTransfer.effectAllowed = "copy";
              }}
              className="group flex cursor-grab items-center justify-between rounded-lg border border-transparent bg-(--surface-1) px-3 py-2.5 text-left transition-all hover:border-(--border-default) hover:bg-(--surface-2) active:cursor-grabbing"
              onClick={() => handleAddPreset(preset)}
            >
              <span
                className="truncate text-[12px] text-(--text-secondary) group-hover:text-(--text-primary)"
                style={{
                  fontFamily: preset.overlay.fontFamily ?? "Inter, sans-serif",
                  fontWeight: preset.overlay.fontWeight ?? "normal",
                  fontSize: Math.min(Number(preset.overlay.fontSize ?? 14), 16),
                }}
              >
                {preset.label}
              </span>
              <PlusIcon className="ml-1 size-3 shrink-0 text-(--text-muted) opacity-0 transition-opacity group-hover:opacity-100" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});
PanelPresets.displayName = "PanelPresets";
