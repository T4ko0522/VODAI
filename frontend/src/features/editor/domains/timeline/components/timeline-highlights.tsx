"use client";

import type { HighlightRegion, HighlightSource } from "../../../types";
import { memo, useMemo } from "react";

type TimelineHighlightsProps = {
  highlights: HighlightRegion[]
  zoomLevel: number
  scrollLeft: number
  viewportWidth: number
  onSeek: (time: number) => void
};

const SOURCE_STYLE: Record<HighlightSource, { bar: string, label: string, badge: string }> = {
  arousal: {
    bar: "bg-rose-500/35 hover:bg-rose-500/55 border-rose-400/60",
    label: "感情ピーク",
    badge: "bg-rose-500/80 text-white",
  },
  volume: {
    bar: "bg-amber-500/35 hover:bg-amber-500/55 border-amber-400/60",
    label: "音量ピーク",
    badge: "bg-amber-500/85 text-black",
  },
};

const ROW_HEIGHT_PX = 6;
const MIN_BAR_WIDTH_PX = 3;

export const TimelineHighlights = memo(({
  highlights,
  zoomLevel,
  scrollLeft,
  viewportWidth,
  onSeek,
}: TimelineHighlightsProps) => {
  const visible = useMemo(() => {
    if (highlights.length === 0)
      return [];
    const leftSec = Math.max(0, scrollLeft / zoomLevel) - 0.5;
    const rightSec = (scrollLeft + viewportWidth) / zoomLevel + 0.5;
    return highlights.filter((h) => {
      const startSec = h.startMs / 1000;
      const endSec = h.endMs / 1000;
      return endSec >= leftSec && startSec <= rightSec;
    });
  }, [highlights, zoomLevel, scrollLeft, viewportWidth]);

  if (visible.length === 0)
    return null;

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 z-30"
      style={{ height: ROW_HEIGHT_PX * 2 + 2 }}
      aria-label="盛り上がりポイント"
    >
      {visible.map((h) => {
        const startSec = h.startMs / 1000;
        const endSec = h.endMs / 1000;
        const left = startSec * zoomLevel - scrollLeft;
        const width = Math.max((endSec - startSec) * zoomLevel, MIN_BAR_WIDTH_PX);
        const top = h.source === "arousal" ? 0 : ROW_HEIGHT_PX + 2;
        const style = SOURCE_STYLE[h.source];
        const tooltip = `${style.label}  z=${h.zScoreMax.toFixed(2)}  max=${h.metricMax.toFixed(2)}`;
        return (
          <button
            key={`${h.source}-${h.startMs}-${h.endMs}`}
            type="button"
            onClick={() => onSeek(startSec)}
            className={`pointer-events-auto absolute cursor-pointer rounded-sm border ${style.bar} transition-colors`}
            style={{
              left: `${left}px`,
              top: `${top}px`,
              width: `${width}px`,
              height: `${ROW_HEIGHT_PX}px`,
            }}
            title={tooltip}
            aria-label={tooltip}
          />
        );
      })}
    </div>
  );
});
TimelineHighlights.displayName = "TimelineHighlights";
