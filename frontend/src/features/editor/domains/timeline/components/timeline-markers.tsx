"use client";

import type { Marker } from "../../../types";
import { memo, useCallback, useState } from "react";
import { FlagIcon } from "../../../shared/components/icons";

type TimelineMarkersProps = {
  markers: Marker[]
  zoomLevel: number
  scrollLeft: number
  viewportWidth: number
  onMarkerClick: (marker: Marker) => void
  onMarkerDoubleClick: (marker: Marker) => void
  onMarkerDelete: (markerId: string) => void
  onMarkerUpdate: (markerId: string, changes: Partial<Marker>) => void
};

const MARKER_COLORS: Record<Marker["color"], string> = {
  red: "#ef4444",
  orange: "#f97316",
  yellow: "#eab308",
  green: "#22c55e",
  blue: "#3b82f6",
  purple: "#a855f7",
  pink: "#ec4899",
};

export const TimelineMarkers = memo(({
  markers,
  zoomLevel,
  scrollLeft,
  viewportWidth,
  onMarkerClick,
  onMarkerDoubleClick: _onMarkerDoubleClick, // FIXME: unused
  onMarkerDelete,
  onMarkerUpdate,
}: TimelineMarkersProps) => {
  const [editingMarkerId, setEditingMarkerId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");

  // Filter visible markers
  const visibleMarkers = markers.filter((m) => {
    const x = m.time * zoomLevel;
    return x >= scrollLeft - 20 && x <= scrollLeft + viewportWidth + 20;
  });

  const handleDoubleClick = useCallback((marker: Marker) => {
    setEditingMarkerId(marker.id);
    setEditLabel(marker.label);
  }, []);

  const handleLabelSubmit = useCallback(
    (markerId: string) => {
      if (editLabel.trim()) {
        onMarkerUpdate(markerId, { label: editLabel.trim() });
      }
      setEditingMarkerId(null);
    },
    [editLabel, onMarkerUpdate],
  );

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-40 h-8">
      {visibleMarkers.map((marker) => {
        const x = marker.time * zoomLevel - scrollLeft;
        const color = MARKER_COLORS[marker.color];
        const isEditing = editingMarkerId === marker.id;

        return (
          <div key={marker.id} className="group pointer-events-auto absolute top-0" style={{ left: `${x}px` }}>
            {/* Marker flag */}
            <button
              type="button"
              onClick={() => onMarkerClick(marker)}
              onDoubleClick={() => handleDoubleClick(marker)}
              onContextMenu={(e) => {
                e.preventDefault();
                onMarkerDelete(marker.id);
              }}
              className="relative flex cursor-pointer flex-col items-center"
              title={`${marker.label || "Marker"} - Click to jump, double-click to edit, right-click to delete`}
              aria-label={`マーカー: ${marker.label || "無題"}`}
            >
              <FlagIcon
                className="size-4 drop-shadow-md transition-transform group-hover:scale-110"
                style={{ color }}
              />
              {/* Marker line */}
              <div
                className="h-6 w-px opacity-50 transition-opacity group-hover:opacity-100"
                style={{ backgroundColor: color }}
              />
            </button>

            {/* Label tooltip/editor */}
            {isEditing
              ? (
                  <div className="absolute top-6 left-1/2 z-50 -translate-x-1/2">
                    <input
                      type="text"
                      value={editLabel}
                      onChange={e => setEditLabel(e.target.value)}
                      onBlur={() => handleLabelSubmit(marker.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter")
                          handleLabelSubmit(marker.id);
                        if (e.key === "Escape")
                          setEditingMarkerId(null);
                      }}
                      autoFocus
                      className="w-32 rounded-sm border border-neutral-600 bg-neutral-900 px-2 py-1 text-xs text-white focus:border-(--accent-primary) focus:outline-none"
                    />
                  </div>
                )
              : marker.label
                ? (
                    <div
                      className="pointer-events-none absolute top-6 left-1/2 -translate-x-1/2 rounded-sm px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap opacity-0 transition-opacity group-hover:opacity-100"
                      style={{ backgroundColor: color, color: "white" }}
                    >
                      {marker.label}
                    </div>
                  )
                : null}
          </div>
        );
      })}
    </div>
  );
});
