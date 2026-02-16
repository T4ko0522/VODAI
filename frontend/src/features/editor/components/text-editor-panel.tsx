"use client";
import type { TextOverlayStyle, TimelineClip } from "../types";
import { memo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";

type TextEditorPanelProps = {
  clip: TimelineClip
  onUpdateClip: (clipId: string, updates: Partial<TimelineClip>) => void
};

const FONT_OPTIONS = [
  { value: "Inter, sans-serif", label: "Inter" },
  { value: "Arial, sans-serif", label: "Arial" },
  { value: "Georgia, serif", label: "Georgia" },
  { value: "Times New Roman, serif", label: "Times New Roman" },
  { value: "Courier New, monospace", label: "Courier New" },
  { value: "Impact, sans-serif", label: "Impact" },
  { value: "Comic Sans MS, cursive", label: "Comic Sans" },
];

const ANIMATION_OPTIONS = [
  { value: "none", label: "None" },
  { value: "fade-in", label: "Fade In" },
  { value: "fade-out", label: "Fade Out" },
  { value: "slide-up", label: "Slide Up" },
  { value: "slide-down", label: "Slide Down" },
  { value: "typewriter", label: "Typewriter" },
];

const PRESET_POSITIONS = [
  { label: "Top Left", x: 15, y: 15 },
  { label: "Top Center", x: 50, y: 15 },
  { label: "Top Right", x: 85, y: 15 },
  { label: "Center Left", x: 15, y: 50 },
  { label: "Center", x: 50, y: 50 },
  { label: "Center Right", x: 85, y: 50 },
  { label: "Bottom Left", x: 15, y: 85 },
  { label: "Bottom Center", x: 50, y: 85 },
  { label: "Bottom Right", x: 85, y: 85 },
];

export const TextEditorPanel = memo(({ clip, onUpdateClip }: TextEditorPanelProps) => {
  const textOverlay = clip.textOverlay;

  if (!textOverlay)
    return null;

  const updateTextOverlay = (updates: Partial<TextOverlayStyle>) => {
    onUpdateClip(clip.id, {
      textOverlay: { ...textOverlay, ...updates },
    });
  };

  return (
    <div className="space-y-4">
      {/* Text Content */}
      <div className="space-y-2">
        <Label className="text-xs text-(--text-muted)">Text Content</Label>
        <Textarea
          value={textOverlay.text}
          onChange={e => updateTextOverlay({ text: e.target.value })}
          placeholder="Enter text..."
          className="h-20 resize-none border-(--border-default) bg-(--surface-0) text-sm"
        />
      </div>

      {/* Font Settings */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label className="text-xs text-(--text-muted)">Font Family</Label>
          <Select value={textOverlay.fontFamily} onValueChange={value => updateTextOverlay({ fontFamily: value })}>
            <SelectTrigger className="h-8 border-(--border-default) bg-(--surface-0) text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FONT_OPTIONS.map(font => (
                <SelectItem key={font.value} value={font.value} className="text-xs">
                  <span style={{ fontFamily: font.value }}>{font.label}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="text-xs text-(--text-muted)">Font Size</Label>
          <div className="flex items-center gap-2">
            <Slider
              value={[textOverlay.fontSize]}
              onValueChange={([value]) => updateTextOverlay({ fontSize: value })}
              min={12}
              max={120}
              step={1}
              className="flex-1"
            />
            <span className="w-8 text-xs text-(--text-muted)">{textOverlay.fontSize}</span>
          </div>
        </div>
      </div>

      {/* Font Weight & Alignment */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label className="text-xs text-(--text-muted)">Font Weight</Label>
          <Select
            value={String(textOverlay.fontWeight)}
            onValueChange={value => updateTextOverlay({ fontWeight: Number(value) as 400 | 500 | 600 | 700 | 800 })}
          >
            <SelectTrigger className="h-8 border-(--border-default) bg-(--surface-0) text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="400" className="text-xs">
                Normal (400)
              </SelectItem>
              <SelectItem value="500" className="text-xs">
                Medium (500)
              </SelectItem>
              <SelectItem value="600" className="text-xs">
                Semibold (600)
              </SelectItem>
              <SelectItem value="700" className="text-xs">
                Bold (700)
              </SelectItem>
              <SelectItem value="800" className="text-xs">
                Extra Bold (800)
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label className="text-xs text-(--text-muted)">Text Align</Label>
          <div className="flex gap-1.5">
            {(["left", "center", "right"] as const).map(align => (
              <Button
                key={align}
                variant="outline"
                size="sm"
                onClick={() => updateTextOverlay({ textAlign: align })}
                className={`h-8 flex-1 ${
                  textOverlay.textAlign === align
                    ? "border-(--tertiary) bg-(--tertiary-muted) text-(--tertiary)"
                    : "border-(--border-default) bg-(--hover-overlay) hover:bg-(--active-overlay)"
                }`}
              >
                {align.charAt(0).toUpperCase() + align.slice(1)}
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* Colors */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label className="text-xs text-(--text-muted)">Text Color</Label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={textOverlay.color}
              onChange={e => updateTextOverlay({ color: e.target.value })}
              className="size-8 cursor-pointer rounded-sm border border-(--border-default)"
            />
            <Input
              value={textOverlay.color}
              onChange={e => updateTextOverlay({ color: e.target.value })}
              className="h-8 flex-1 border-(--border-default) bg-(--surface-0) text-xs"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs text-(--text-muted)">Background Color</Label>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={textOverlay.backgroundColor}
              onChange={e => updateTextOverlay({ backgroundColor: e.target.value })}
              className="size-8 cursor-pointer rounded-sm border border-(--border-default)"
            />
            <Input
              value={textOverlay.backgroundColor}
              onChange={e => updateTextOverlay({ backgroundColor: e.target.value })}
              className="h-8 flex-1 border-(--border-default) bg-(--surface-0) text-xs"
            />
          </div>
        </div>
      </div>

      {/* Background Opacity */}
      <div className="space-y-2">
        <Label className="text-xs text-(--text-muted)">Background Opacity</Label>
        <div className="flex items-center gap-2">
          <Slider
            value={[textOverlay.backgroundOpacity]}
            onValueChange={([value]) => updateTextOverlay({ backgroundOpacity: value })}
            min={0}
            max={100}
            step={5}
            className="flex-1"
          />
          <span className="w-8 text-xs text-(--text-muted)">
            {textOverlay.backgroundOpacity}
            %
          </span>
        </div>
      </div>

      {/* Position */}
      <div className="space-y-2">
        <Label className="text-xs text-(--text-muted)">Position</Label>
        <div className="grid grid-cols-3 gap-1">
          {PRESET_POSITIONS.map(pos => (
            <Button
              key={pos.label}
              variant="outline"
              size="sm"
              className={`h-7 text-[10px] ${
                textOverlay.position.x === pos.x && textOverlay.position.y === pos.y
                  ? "border-(--tertiary) bg-(--tertiary-muted)"
                  : "border-(--border-default) bg-(--surface-0)"
              }`}
              onClick={() => updateTextOverlay({ position: { x: pos.x, y: pos.y } })}
            >
              {pos.label}
            </Button>
          ))}
        </div>
      </div>

      {/* Custom Position */}
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label className="text-xs text-(--text-muted)">X Position (%)</Label>
          <div className="flex items-center gap-2">
            <Slider
              value={[textOverlay.position.x]}
              onValueChange={([value]) => updateTextOverlay({ position: { ...textOverlay.position, x: value } })}
              min={0}
              max={100}
              step={1}
              className="flex-1"
            />
            <span className="w-8 text-xs text-(--text-muted)">{textOverlay.position.x}</span>
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-xs text-(--text-muted)">Y Position (%)</Label>
          <div className="flex items-center gap-2">
            <Slider
              value={[textOverlay.position.y]}
              onValueChange={([value]) => updateTextOverlay({ position: { ...textOverlay.position, y: value } })}
              min={0}
              max={100}
              step={1}
              className="flex-1"
            />
            <span className="w-8 text-xs text-(--text-muted)">{textOverlay.position.y}</span>
          </div>
        </div>
      </div>

      {/* Animation */}
      <div className="space-y-2">
        <Label className="text-xs text-(--text-muted)">Animation</Label>
        <Select
          value={textOverlay.animation}
          onValueChange={value => updateTextOverlay({ animation: value as TextOverlayStyle["animation"] })}
        >
          <SelectTrigger className="h-8 border-(--border-default) bg-(--surface-0) text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ANIMATION_OPTIONS.map(anim => (
              <SelectItem key={anim.value} value={anim.value} className="text-xs">
                {anim.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
});
