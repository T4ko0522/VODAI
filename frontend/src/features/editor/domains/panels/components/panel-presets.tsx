"use client";

import type { TextOverlayStyle } from "../../../types";
import { memo, useCallback } from "react";
import { PlusIcon } from "../../../shared/components/icons";
import { DEFAULT_PRESETS } from "./text-presets";

export type TextPreset = {
  id: string
  label: string
  overlay: Partial<TextOverlayStyle>
};

type PanelPresetsProps = {
  presets?: TextPreset[]
  onAddToTimeline: (preset: TextPreset) => void
};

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
        <span className="text-[11px] font-bold tracking-widest text-(--text-tertiary) uppercase">
          プリセット
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        <div className="grid grid-cols-2 gap-1.5">
          {list.map(preset => (
            <button
              key={preset.id}
              type="button"
              draggable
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
