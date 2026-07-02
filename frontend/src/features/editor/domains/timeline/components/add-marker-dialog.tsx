"use client";

import type { Marker } from "../../../types";
import { useCallback, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type AddMarkerDialogProps = {
  isOpen: boolean
  onClose: () => void
  onAdd: (marker: Omit<Marker, "id">) => void
  time: number
};

const COLORS: Marker["color"][] = ["red", "orange", "yellow", "green", "blue", "purple", "pink"];

const COLOR_HEX: Record<Marker["color"], string> = {
  red: "#ef4444",
  orange: "#f97316",
  yellow: "#eab308",
  green: "#22c55e",
  blue: "#3b82f6",
  purple: "#a855f7",
  pink: "#ec4899",
};

export function AddMarkerDialog({ isOpen, onClose, onAdd, time }: AddMarkerDialogProps) {
  const [label, setLabel] = useState("");
  const [color, setColor] = useState<Marker["color"]>("blue");

  const handleAdd = useCallback(() => {
    onAdd({ time, label: label.trim() || `Marker at ${time.toFixed(2)}s`, color });
    setLabel("");
    setColor("blue");
    onClose();
  }, [time, label, color, onAdd, onClose]);

  const formatTime = (t: number) => {
    const m = Math.floor(t / 60);
    const s = Math.floor(t % 60);
    const ms = Math.floor((t % 1) * 100);
    return `${m}:${s.toString().padStart(2, "0")}.${ms.toString().padStart(2, "0")}`;
  };

  return (
    <Dialog open={isOpen} onOpenChange={open => !open && onClose()}>
      <DialogContent className="border-(--border-default) bg-(--surface-1) sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle className="text-white">Add Marker</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label className="text-(--text-secondary)">Time</Label>
            <div className="rounded-sm bg-(--surface-2) px-3 py-2 font-mono text-sm text-(--text-tertiary)">
              {formatTime(time)}
            </div>
          </div>
          <div className="space-y-2">
            <Label className="text-(--text-secondary)">Label</Label>
            <Input
              value={label}
              onChange={e => setLabel(e.target.value)}
              placeholder="Enter marker label..."
              className="border-(--border-default) bg-(--surface-2) text-white"
              onKeyDown={e => e.key === "Enter" && handleAdd()}
            />
          </div>
          <div className="space-y-2">
            <Label className="text-(--text-secondary)">Color</Label>
            <div className="flex gap-2">
              {COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`size-8 rounded-full border-2 transition-all ${
                    color === c ? "scale-110 border-white" : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: COLOR_HEX[c] }}
                  aria-label={`色: ${c}`}
                />
              ))}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} className="text-(--text-tertiary)">
            Cancel
          </Button>
          <Button onClick={handleAdd} className="bg-(--tertiary) hover:bg-(--tertiary-hover)">
            Add Marker
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
