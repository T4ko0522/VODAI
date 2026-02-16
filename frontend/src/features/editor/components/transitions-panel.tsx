"use client";

import type * as React from "react";
import type { TimelineClip, TransitionType } from "../types";
import { memo, useCallback, useEffect, useState } from "react";
import { CrossDissolveIcon, TransitionIcon } from "./icons";
import { PanelContainer, PanelContent, PanelHeader } from "./panel-primitives";

type TransitionsPanelProps = {
  onClose: () => void
  onApplyTransition: (type: TransitionType, duration?: number) => void
  onUpdateClip?: (clipId: string, updates: Partial<TimelineClip>) => void
  clips: TimelineClip[]
  selectedClipIds: string[]
  selectedClipId?: string | null
  currentTransition?: { type: TransitionType, duration: number } | null
};

type TransitionDef = {
  type: TransitionType
  label: string
  description: string
  icon: React.ReactNode
  preview: React.ReactNode
};

const TRANSITIONS: TransitionDef[] = [
  {
    type: "cross-dissolve",
    label: "Cross Dissolve",
    description: "Smoothly blend between clips",
    icon: <CrossDissolveIcon className="size-5" />,
    preview: <CrossDissolvePreview />,
  },
  {
    type: "fade-black",
    label: "Dip to Black",
    description: "Fade through black",
    icon: <div className="size-5 rounded-sm border border-neutral-700 bg-black" />,
    preview: <DipToBlackPreview />,
  },
  {
    type: "fade-white",
    label: "Dip to White",
    description: "Fade through white",
    icon: <div className="size-5 rounded-sm bg-white" />,
    preview: <DipToWhitePreview />,
  },
  {
    type: "wipe-left",
    label: "Wipe Left",
    description: "Reveal clip from right to left",
    icon: <TransitionIcon className="size-5 rotate-180" />,
    preview: <WipePreview direction="left" />,
  },
  {
    type: "wipe-right",
    label: "Wipe Right",
    description: "Reveal clip from left to right",
    icon: <TransitionIcon className="size-5" />,
    preview: <WipePreview direction="right" />,
  },
];

function CrossDissolvePreview() {
  return (
    <div className="relative size-full">
      <div className="absolute inset-0 animate-pulse bg-(--accent-primary)" />
      <div
        className="absolute inset-0 animate-[pulse_2s_ease-in-out_infinite_0.5s] bg-(--accent-secondary)"
        style={{ mixBlendMode: "overlay" }}
      />
    </div>
  );
}

function DipToBlackPreview() {
  return (
    <div className="relative size-full overflow-hidden">
      <div className="absolute inset-0 bg-(--accent-primary)" />
      <div className="absolute inset-0 animate-[fadeInOut_2s_ease-in-out_infinite] bg-black" />
    </div>
  );
}

function DipToWhitePreview() {
  return (
    <div className="relative size-full overflow-hidden">
      <div className="absolute inset-0 bg-(--accent-primary)" />
      <div className="absolute inset-0 animate-[fadeInOut_2s_ease-in-out_infinite] bg-white" />
    </div>
  );
}

function WipePreview({ direction }: { direction: "left" | "right" }) {
  return (
    <div className="relative size-full overflow-hidden">
      <div className="absolute inset-0 bg-(--accent-primary)" />
      <div
        className={`absolute inset-0 bg-(--accent-secondary) ${
          direction === "left"
            ? "animate-[wipeLeft_2s_ease-in-out_infinite]"
            : "animate-[wipeRight_2s_ease-in-out_infinite]"
        }`}
        style={{
          clipPath: direction === "left" ? "inset(0 0 0 100%)" : "inset(0 100% 0 0)",
        }}
      />
    </div>
  );
}

const TransitionCard = memo(({
  transition,
  isSelected,
  isDisabled,
  onSelect,
}: {
  transition: TransitionDef
  isSelected: boolean
  isDisabled: boolean
  onSelect: () => void
}) => {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <div
      className={`relative cursor-pointer overflow-hidden rounded-lg border transition-all ${
        isDisabled
          ? "cursor-not-allowed border-(--border-default) opacity-40"
          : isSelected
            ? "border-(--accent-primary) bg-(--accent-bg-subtle) ring-1 ring-(--accent-ring)"
            : "border-(--border-default) hover:border-(--border-strong) hover:bg-(--hover-overlay)"
      }`}
      onClick={() => !isDisabled && onSelect()}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      {/* Preview Area */}
      <div className="relative aspect-video overflow-hidden bg-neutral-900">
        {isHovered && !isDisabled
          ? (
              transition.preview
            )
          : (
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-neutral-600">{transition.icon}</div>
              </div>
            )}
        {isSelected && (
          <div className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-(--accent-primary)">
            <svg className="size-3 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
        )}
      </div>

      {/* Label */}
      <div className="p-2.5">
        <h4 className={`text-xs font-medium ${isSelected ? "text-(--accent-text)" : "text-neutral-300"}`}>
          {transition.label}
        </h4>
        <p className="mt-0.5 text-[10px] text-neutral-500">{transition.description}</p>
      </div>
    </div>
  );
});

const DurationSlider = memo(({
  value,
  onChange,
}: {
  value: number
  onChange: (value: number) => void
}) => {
  const presets = [0.5, 1, 1.5, 2, 3];

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-(--border-default) bg-(--hover-overlay) p-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-neutral-400">Duration</span>
        <span className="font-mono text-sm text-(--accent-text)">
          {value.toFixed(1)}
          s
        </span>
      </div>

      <input
        type="range"
        min="0.1"
        max="5"
        step="0.1"
        value={value}
        onChange={e => onChange(Number.parseFloat(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-neutral-700 [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-(--accent-primary) [&::-webkit-slider-thumb]:shadow-(--accent-shadow)"
      />

      <div className="flex gap-1.5">
        {presets.map(preset => (
          <button
            key={preset}
            type="button"
            onClick={() => onChange(preset)}
            className={`flex-1 rounded-sm py-1.5 text-xs font-medium transition-all ${
              value === preset
                ? "bg-(--accent-primary) text-white"
                : "bg-(--hover-overlay) text-neutral-400 hover:bg-(--active-overlay) hover:text-white"
            }`}
          >
            {preset}
            s
          </button>
        ))}
      </div>
    </div>
  );
});

export const TransitionsPanel = memo(({
  onClose,
  onApplyTransition,
  onUpdateClip: _onUpdateClip, // FIXME: unused
  clips: _clips, // FIXME: unused
  selectedClipIds: _selectedClipIds, // FIXME: unused
  selectedClipId,
  currentTransition,
}: TransitionsPanelProps) => {
  const [selectedType, setSelectedType] = useState<TransitionType | null>(currentTransition?.type || null);
  const [duration, setDuration] = useState(currentTransition?.duration || 1);

  // Sync with prop changes
  useEffect(() => {
    if (currentTransition) {
      setSelectedType(currentTransition.type);
      setDuration(currentTransition.duration);
    }
    else {
      setSelectedType(null);
    }
  }, [currentTransition]);

  const handleApply = useCallback(() => {
    if (selectedType && selectedClipId) {
      onApplyTransition(selectedType, duration);
    }
  }, [selectedType, duration, selectedClipId, onApplyTransition]);

  const handleRemove = useCallback(() => {
    if (selectedClipId) {
      onApplyTransition("none");
      setSelectedType(null);
    }
  }, [selectedClipId, onApplyTransition]);

  return (
    <PanelContainer>
      <PanelHeader title="Transitions" onClose={onClose} />

      <PanelContent className="p-0">
        <div className="flex flex-col gap-4 p-4">
          {/* Warning if no clip selected */}
          {!selectedClipId && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 text-xs text-amber-200/70">
              <svg
                className="mt-0.5 size-4 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              <span>Select a clip on the timeline to apply transitions.</span>
            </div>
          )}

          {/* Transition Grid */}
          <div className="grid grid-cols-2 gap-3">
            {TRANSITIONS.map(trans => (
              <TransitionCard
                key={trans.type}
                transition={trans}
                isSelected={selectedType === trans.type}
                isDisabled={!selectedClipId}
                onSelect={() => setSelectedType(trans.type)}
              />
            ))}
          </div>

          {/* Duration Control */}
          {selectedType && selectedType !== "none" && selectedClipId && (
            <DurationSlider value={duration} onChange={setDuration} />
          )}

          {/* Apply/Remove Buttons */}
          {selectedClipId && (
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={handleApply}
                disabled={!selectedType || selectedType === "none"}
                className={`w-full rounded-lg py-2.5 text-sm font-medium transition-all ${
                  selectedType && selectedType !== "none"
                    ? "bg-(--accent-primary) text-white hover:bg-(--accent-hover)"
                    : "cursor-not-allowed bg-neutral-800 text-neutral-500"
                }`}
              >
                Apply Transition
              </button>

              {currentTransition && currentTransition.type !== "none" && (
                <button
                  type="button"
                  onClick={handleRemove}
                  className="w-full rounded-lg border border-red-500/30 py-2.5 text-sm font-medium text-red-400 transition-all hover:bg-red-500/10"
                >
                  Remove Transition
                </button>
              )}
            </div>
          )}
        </div>
      </PanelContent>

      {/* Custom keyframes for animations */}
      <style jsx global>
        {`
        @keyframes fadeInOut {
          0%, 100% { opacity: 0; }
          50% { opacity: 1; }
        }
        @keyframes wipeLeft {
          0%, 100% { clip-path: inset(0 0 0 100%); }
          50% { clip-path: inset(0 0 0 0); }
        }
        @keyframes wipeRight {
          0%, 100% { clip-path: inset(0 100% 0 0); }
          50% { clip-path: inset(0 0 0 0); }
        }
      `}
      </style>
    </PanelContainer>
  );
});

TransitionsPanel.displayName = "TransitionsPanel";
