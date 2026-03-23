"use client";

import type { TextOverlayStyle, TimelineClip } from "../../../types";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { buildDropShadowFilter } from "../utils/text-overlay-styles";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type PreviewOverlayProps = {
  clips: TimelineClip[]
  currentTime: number
  selectedClipIds: string[]
  compositionWidth: number
  compositionHeight: number
  playerZoom: number
  onSelectClip: (id: string) => void
  onClipUpdate: (id: string, chg: Partial<TimelineClip>) => void
};

type DragMode = "move" | "resize-tl" | "resize-tr" | "resize-bl" | "resize-br" | "rotate";

type DragState = {
  clipId: string
  mode: DragMode
  startX: number
  startY: number
  initPosX: number
  initPosY: number
  initFontSize: number
  initRotation: number
  centerX: number
  centerY: number
};

type ContextMenuState = {
  clipId: string
  x: number
  y: number
} | null;

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const HANDLE_SIZE = 8;

const CORNER_CURSORS: Record<string, string> = {
  "resize-tl": "nwse-resize",
  "resize-tr": "nesw-resize",
  "resize-br": "nwse-resize",
  "resize-bl": "nesw-resize",
};

const SHADOW_PRESETS: Array<{ label: string, value: string }> = [
  { label: "なし", value: "none" },
  { label: "ドロップシャドウ", value: "2px 2px 4px rgba(0,0,0,0.8)" },
  { label: "グロー", value: "0 0 8px rgba(255,255,255,0.8)" },
  { label: "アウトライン", value: "1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000" },
  { label: "ネオン", value: "0 0 7px #fff, 0 0 10px #fff, 0 0 21px #fff, 0 0 42px #0fa, 0 0 82px #0fa" },
  { label: "強い影", value: "3px 3px 6px rgba(0,0,0,0.9)" },
];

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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Snap a value to a target if within threshold */
function snap(v: number, target: number, threshold: number): number {
  return Math.abs(v - target) < threshold ? target : v;
}

/** Snap position to common guide lines (center, thirds, edges) */
const POSITION_SNAP_TARGETS = [0, 10, 25, 33.3, 50, 66.7, 75, 90, 100];
const POSITION_SNAP_THRESHOLD = 1.5; // percentage

function snapPosition(v: number): number {
  for (const target of POSITION_SNAP_TARGETS) {
    const snapped = snap(v, target, POSITION_SNAP_THRESHOLD);
    if (snapped !== v)
      return Math.round(snapped * 10) / 10;
  }
  return Math.round(v * 10) / 10;
}

/** Snap rotation to common angles */
const ROTATION_SNAP_TARGETS = [-180, -135, -90, -45, 0, 45, 90, 135, 180];
const ROTATION_SNAP_THRESHOLD = 4; // degrees

function snapRotation(deg: number): number {
  for (const target of ROTATION_SNAP_TARGETS) {
    const snapped = snap(deg, target, ROTATION_SNAP_THRESHOLD);
    if (snapped !== deg)
      return snapped;
  }
  return Math.round(deg);
}

function getVisibleTextClips(clips: TimelineClip[], currentTime: number): TimelineClip[] {
  return clips.filter(
    c => c.textOverlay && currentTime >= c.start && currentTime < c.start + c.duration,
  );
}

function updateOverlay(
  clips: TimelineClip[],
  clipId: string,
  patch: Partial<TextOverlayStyle>,
  onClipUpdate: (id: string, chg: Partial<TimelineClip>) => void,
): void {
  const clip = clips.find(c => c.id === clipId);
  if (!clip?.textOverlay)
    return;
  onClipUpdate(clipId, {
    textOverlay: { ...clip.textOverlay, ...patch },
  });
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function ContextMenu({
  menu,
  clips,
  onClipUpdate,
  onClose,
}: {
  menu: NonNullable<ContextMenuState>
  clips: TimelineClip[]
  onClipUpdate: (id: string, chg: Partial<TimelineClip>) => void
  onClose: () => void
}) {
  const clip = clips.find(c => c.id === menu.clipId);
  const overlay = clip?.textOverlay;
  if (!overlay)
    return null;

  const update = (patch: Partial<TextOverlayStyle>) => {
    updateOverlay(clips, menu.clipId, patch, onClipUpdate);
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-100"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        className="fixed z-101 w-56 rounded-lg border border-white/10 bg-neutral-900/95 p-1.5 shadow-2xl backdrop-blur-sm"
        style={{ left: menu.x, top: menu.y }}
      >
        {/* Text color */}
        <div className="px-2 py-1.5">
          <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">テキスト色</p>
          <div className="flex flex-wrap gap-1">
            {COLOR_PRESETS.map(color => (
              <button
                key={color}
                type="button"
                className={`size-5 rounded-full border-2 transition-transform hover:scale-110 ${overlay.color === color ? "border-blue-500" : "border-white/20"}`}
                style={{ backgroundColor: color }}
                onClick={() => update({ color })}
              />
            ))}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <input
              type="color"
              value={overlay.color}
              onChange={e => update({ color: e.target.value })}
              className="size-5 cursor-pointer rounded-sm border-0 bg-transparent p-0"
            />
            <span className="font-mono text-[10px] text-neutral-400">{overlay.color}</span>
          </div>
        </div>

        <div className="mx-1 my-0.5 h-px bg-white/10" />

        {/* Background color */}
        <div className="px-2 py-1.5">
          <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">背景色</p>
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={overlay.backgroundColor}
              onChange={e => update({ backgroundColor: e.target.value })}
              className="size-5 cursor-pointer rounded-sm border-0 bg-transparent p-0"
            />
            <input
              type="range"
              min={0}
              max={100}
              value={overlay.backgroundOpacity}
              onChange={e => update({ backgroundOpacity: Number(e.target.value) })}
              className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-neutral-700 accent-blue-500"
            />
            <span className="w-8 text-right font-mono text-[10px] text-neutral-400">
              {overlay.backgroundOpacity}
              %
            </span>
          </div>
        </div>

        <div className="mx-1 my-0.5 h-px bg-white/10" />

        {/* Text shadow */}
        <div className="px-2 py-1.5">
          <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">テキストシャドウ</p>
          <div className="flex flex-col gap-0.5">
            {SHADOW_PRESETS.map(preset => (
              <button
                key={preset.label}
                type="button"
                className={`rounded-sm px-2 py-1 text-left text-[11px] transition-colors ${
                  (overlay.textShadow ?? "none") === preset.value
                    ? "bg-blue-500/20 text-blue-300"
                    : "text-neutral-300 hover:bg-white/5"
                }`}
                onClick={() => update({ textShadow: preset.value })}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mx-1 my-0.5 h-px bg-white/10" />

        {/* Font weight */}
        <div className="px-2 py-1.5">
          <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-neutral-400 uppercase">太さ</p>
          <div className="flex gap-1">
            {(["normal", "bold"] as const).map(w => (
              <button
                key={w}
                type="button"
                className={`flex-1 rounded-sm px-2 py-1 text-[11px] transition-colors ${
                  overlay.fontWeight === w
                    ? "bg-blue-500/20 text-blue-300"
                    : "text-neutral-300 hover:bg-white/5"
                }`}
                style={{ fontWeight: w }}
                onClick={() => update({ fontWeight: w })}
              >
                {w === "normal" ? "標準" : "太字"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function InlineTextEditor({
  clipId,
  overlay,
  fontSize,
  clips,
  onClipUpdate,
  onDone,
}: {
  clipId: string
  overlay: TextOverlayStyle
  fontSize: number
  clips: TimelineClip[]
  onClipUpdate: (id: string, chg: Partial<TimelineClip>) => void
  onDone: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(overlay.text);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const commit = useCallback(() => {
    const trimmed = text.trim();
    if (trimmed && trimmed !== overlay.text) {
      updateOverlay(clips, clipId, { text: trimmed }, onClipUpdate);
    }
    onDone();
  }, [text, overlay.text, clips, clipId, onClipUpdate, onDone]);

  return (
    <input
      ref={inputRef}
      type="text"
      value={text}
      onChange={e => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter")
          commit();
        if (e.key === "Escape")
          onDone();
        e.stopPropagation();
      }}
      onClick={e => e.stopPropagation()}
      className="rounded-sm border-2 border-blue-500 bg-black/80 px-2 py-1 text-center text-white outline-none"
      style={{
        fontSize,
        fontFamily: overlay.fontFamily,
        fontWeight: overlay.fontWeight,
        minWidth: "4ch",
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

function PreviewOverlayInner({
  clips,
  currentTime,
  selectedClipIds,
  compositionWidth: _compositionWidth,
  compositionHeight,
  playerZoom: _playerZoom,
  onSelectClip,
  onClipUpdate,
}: PreviewOverlayProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [, forceRender] = useState(0);
  const [editingClipId, setEditingClipId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [containerHeight, setContainerHeight] = useState(0);

  // Track actual rendered height for accurate font size scaling
  useEffect(() => {
    const el = containerRef.current;
    if (!el)
      return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height ?? 0;
      setContainerHeight(h);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  /** Convert composition-space fontSize to overlay pixel fontSize */
  const scaledFontSize = useCallback(
    (fontSize: number) => containerHeight > 0 ? fontSize * (containerHeight / compositionHeight) : 0,
    [containerHeight, compositionHeight],
  );

  const visibleTextClips = getVisibleTextClips(clips, currentTime);
  const selectedId = selectedClipIds[0] ?? null;

  // --- Drag handlers ---

  const handlePointerDown = useCallback(
    (e: React.PointerEvent, clipId: string, mode: DragMode) => {
      e.stopPropagation();
      e.preventDefault();
      const container = containerRef.current;
      if (!container)
        return;

      const clip = clips.find(c => c.id === clipId);
      if (!clip?.textOverlay)
        return;

      onSelectClip(clipId);
      setContextMenu(null);

      const rect = container.getBoundingClientRect();
      const posX = clip.textOverlay.position.x;
      const posY = clip.textOverlay.position.y;

      dragRef.current = {
        clipId,
        mode,
        startX: e.clientX,
        startY: e.clientY,
        initPosX: posX,
        initPosY: posY,
        initFontSize: clip.textOverlay.fontSize,
        initRotation: clip.textOverlay.rotation ?? 0,
        centerX: rect.left + (posX / 100) * rect.width,
        centerY: rect.top + (posY / 100) * rect.height,
      };

      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      forceRender(n => n + 1);
    },
    [clips, onSelectClip],
  );

  const handlePointerMove = useCallback(
    (e: PointerEvent) => {
      const drag = dragRef.current;
      const container = containerRef.current;
      if (!drag || !container)
        return;

      const rect = container.getBoundingClientRect();
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;

      if (drag.mode === "move") {
        const rawX = clamp(drag.initPosX + (dx / rect.width) * 100, 0, 100);
        const rawY = clamp(drag.initPosY + (dy / rect.height) * 100, 0, 100);
        updateOverlay(clips, drag.clipId, {
          position: { x: snapPosition(rawX), y: snapPosition(rawY) },
        }, onClipUpdate);
      }
      else if (drag.mode === "rotate") {
        const angle = Math.atan2(e.clientY - drag.centerY, e.clientX - drag.centerX);
        const startAngle = Math.atan2(drag.startY - drag.centerY, drag.startX - drag.centerX);
        const deltaDeg = ((angle - startAngle) * 180) / Math.PI;
        updateOverlay(clips, drag.clipId, {
          rotation: snapRotation(drag.initRotation + deltaDeg),
        }, onClipUpdate);
      }
      else {
        const sign = (drag.mode === "resize-br" || drag.mode === "resize-tr") ? 1 : -1;
        const directedDistance = sign * (dx + dy) / 2;
        const scaleFactor = 1 + directedDistance / (rect.height * 0.5);
        const newFontSize = clamp(Math.round(drag.initFontSize * scaleFactor), 12, 200);
        updateOverlay(clips, drag.clipId, { fontSize: newFontSize }, onClipUpdate);
      }
    },
    [clips, onClipUpdate],
  );

  const handlePointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  useEffect(() => {
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
    };
  }, [handlePointerMove, handlePointerUp]);

  // --- Double click for inline edit ---

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent, clipId: string) => {
      e.stopPropagation();
      setEditingClipId(clipId);
      setContextMenu(null);
    },
    [],
  );

  // --- Right click for context menu ---

  const handleContextMenu = useCallback(
    (e: React.MouseEvent, clipId: string) => {
      e.preventDefault();
      e.stopPropagation();
      onSelectClip(clipId);
      setEditingClipId(null);
      setContextMenu({ clipId, x: e.clientX, y: e.clientY });
    },
    [onSelectClip],
  );

  const handleBackgroundClick = useCallback(() => {
    onSelectClip("");
    setContextMenu(null);
    setEditingClipId(null);
  }, [onSelectClip]);

  return (
    <div
      ref={containerRef}
      className="pointer-events-auto absolute inset-0 z-20"
      onClick={handleBackgroundClick}
      onContextMenu={(e) => { e.preventDefault(); }}
    >
      {/* Snap guide lines for selected clip */}
      {(() => {
        const sel = visibleTextClips.find(c => c.id === selectedId);
        if (!sel?.textOverlay || editingClipId)
          return null;
        const pos = sel.textOverlay.position;
        const xSnapped = POSITION_SNAP_TARGETS.some(t => Math.abs(pos.x - t) < 0.1);
        const ySnapped = POSITION_SNAP_TARGETS.some(t => Math.abs(pos.y - t) < 0.1);
        return (
          <>
            {xSnapped && (
              <div
                className="pointer-events-none absolute inset-y-0 w-px border-l border-dashed border-blue-400/50"
                style={{ left: `${pos.x}%` }}
              />
            )}
            {ySnapped && (
              <div
                className="pointer-events-none absolute inset-x-0 h-px border-t border-dashed border-blue-400/50"
                style={{ top: `${pos.y}%` }}
              />
            )}
          </>
        );
      })()}

      {visibleTextClips.map((clip) => {
        const overlay = clip.textOverlay!;
        const isSelected = clip.id === selectedId;
        const isEditing = clip.id === editingClipId;
        const x = overlay.position.x;
        const y = overlay.position.y;
        const rotation = overlay.rotation ?? 0;
        const strokes = overlay.strokes ?? [];
        const dropShadows = overlay.dropShadows ?? [];
        const hasDropShadows = dropShadows.length > 0;
        const filterValue = hasDropShadows ? buildDropShadowFilter(dropShadows) : undefined;
        const textShadowValue = hasDropShadows ? "none" : (overlay.textShadow ?? "none");
        const bgColor = overlay.backgroundOpacity > 0
          ? `${overlay.backgroundColor}${Math.round(overlay.backgroundOpacity * 2.55).toString(16).padStart(2, "0")}`
          : "transparent";

        return (
          <div
            key={clip.id}
            className="absolute"
            style={{
              left: `${x}%`,
              top: `${y}%`,
              transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
            }}
          >
            {isEditing
              ? (
                  <InlineTextEditor
                    clipId={clip.id}
                    overlay={overlay}
                    fontSize={scaledFontSize(overlay.fontSize)}
                    clips={clips}
                    onClipUpdate={onClipUpdate}
                    onDone={() => setEditingClipId(null)}
                  />
                )
              : (
                  <div
                    className={`cursor-move rounded-sm select-none ${
                      isSelected
                        ? "bg-blue-500/10 ring-2 ring-blue-500"
                        : "hover:ring-2 hover:ring-white/30"
                    }`}
                    style={{ filter: filterValue }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectClip(clip.id);
                    }}
                    onDoubleClick={e => handleDoubleClick(e, clip.id)}
                    onContextMenu={e => handleContextMenu(e, clip.id)}
                    onPointerDown={e => handlePointerDown(e, clip.id, "move")}
                    onDragOver={(e) => {
                      if (e.dataTransfer.types.includes("application/vnd.vodai.text-font")
                        || e.dataTransfer.types.includes("application/vnd.vodai.text-preset")) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "copy";
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const fontData = e.dataTransfer.getData("application/vnd.vodai.text-font");
                      const presetData = e.dataTransfer.getData("application/vnd.vodai.text-preset");
                      try {
                        if (fontData) {
                          const { fontFamily } = JSON.parse(fontData) as { fontFamily: string };
                          updateOverlay(clips, clip.id, { fontFamily }, onClipUpdate);
                        }
                        else if (presetData) {
                          const patch = JSON.parse(presetData) as Partial<TextOverlayStyle>;
                          // Keep existing text and position, apply style
                          const { text: _t, position: _p, ...stylePatch } = patch;
                          updateOverlay(clips, clip.id, stylePatch, onClipUpdate);
                        }
                      }
                      catch { /* invalid JSON */ }
                    }}
                  >
                    <div style={{ position: "relative" }}>
                      {strokes.map((stroke, i) => (
                        <span
                          key={`stroke-${stroke.color}-${stroke.width}-${i}`}
                          style={{
                            position: "absolute",
                            inset: 0,
                            fontSize: scaledFontSize(overlay.fontSize),
                            fontFamily: overlay.fontFamily,
                            fontWeight: overlay.fontWeight,
                            textAlign: overlay.textAlign,
                            padding: "0.25em 0.5em",
                            whiteSpace: "nowrap",
                            color: stroke.color,
                            WebkitTextStroke: `${stroke.width}px ${stroke.color}`,
                            paintOrder: "stroke fill",
                            zIndex: i,
                            pointerEvents: "none",
                          }}
                        >
                          {overlay.text}
                        </span>
                      ))}
                      <span
                        style={{
                          position: "relative",
                          fontSize: scaledFontSize(overlay.fontSize),
                          fontFamily: overlay.fontFamily,
                          fontWeight: overlay.fontWeight,
                          color: overlay.color,
                          backgroundColor: bgColor,
                          textAlign: overlay.textAlign,
                          textShadow: textShadowValue,
                          padding: "0.25em 0.5em",
                          whiteSpace: "nowrap",
                          zIndex: strokes.length,
                        }}
                      >
                        {overlay.text}
                      </span>
                    </div>
                  </div>
                )}

            {/* Selection handles (hidden during editing) */}
            {isSelected && !isEditing && (
              <>
                {(["resize-tl", "resize-tr", "resize-bl", "resize-br"] as const).map((mode) => {
                  const isTop = mode.includes("t");
                  const isLeft = mode.includes("l");
                  return (
                    <div
                      key={mode}
                      className="absolute z-30 rounded-full border-2 border-blue-500 bg-white"
                      style={{
                        width: HANDLE_SIZE,
                        height: HANDLE_SIZE,
                        top: isTop ? -HANDLE_SIZE / 2 : undefined,
                        bottom: !isTop ? -HANDLE_SIZE / 2 : undefined,
                        left: isLeft ? -HANDLE_SIZE / 2 : undefined,
                        right: !isLeft ? -HANDLE_SIZE / 2 : undefined,
                        cursor: CORNER_CURSORS[mode],
                      }}
                      onPointerDown={e => handlePointerDown(e, clip.id, mode)}
                    />
                  );
                })}

                {/* Rotation handle */}
                <div
                  className="absolute left-1/2 z-30 flex -translate-x-1/2 flex-col items-center"
                  style={{ bottom: "100%", marginBottom: 4 }}
                >
                  <div
                    className="flex size-5 cursor-grab items-center justify-center rounded-full border-2 border-blue-500 bg-white active:cursor-grabbing"
                    onPointerDown={e => handlePointerDown(e, clip.id, "rotate")}
                    title="回転"
                  >
                    <svg viewBox="0 0 16 16" className="size-3 text-blue-500" fill="currentColor">
                      <path d="M8 1a7 7 0 0 1 7 7h-2a5 5 0 0 0-5-5V1zm0 14a7 7 0 0 1-7-7h2a5 5 0 0 0 5 5v2z" />
                      <path d="M8 0l3 3-3 3V0zM8 16l-3-3 3-3v6z" />
                    </svg>
                  </div>
                  <div className="h-3 w-px bg-blue-500" />
                </div>

                {/* Info badge */}
                <div
                  className="absolute left-0 z-30 rounded-sm bg-blue-500 px-1.5 py-0.5 font-mono text-[9px] whitespace-nowrap text-white"
                  style={{ top: "100%", marginTop: 4 }}
                >
                  {Math.round(overlay.fontSize)}
                  px
                  {rotation !== 0 && ` · ${rotation}°`}
                </div>
              </>
            )}
          </div>
        );
      })}

      {/* Context menu */}
      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          clips={clips}
          onClipUpdate={onClipUpdate}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}

export const PreviewOverlay = memo(PreviewOverlayInner);
PreviewOverlay.displayName = "PreviewOverlay";
