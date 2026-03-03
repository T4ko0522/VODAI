"use client";

import { useEffect, useRef } from "react";

type ShortcutHandlers = {
  onPlayPause?: () => void
  onUndo?: () => void
  onRedo?: () => void
  onCut?: () => void
  onDuplicate?: () => void
  onDelete?: () => void
  onRippleDelete?: () => void
  onEscape?: () => void
  onSave?: () => void
};

export function useShortcuts(handlers: ShortcutHandlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is typing in an input
      if (
        document.activeElement?.tagName === "INPUT"
        || document.activeElement?.tagName === "TEXTAREA"
        || (document.activeElement as HTMLElement)?.isContentEditable
      ) {
        return;
      }

      const h = handlersRef.current;

      // Space: Play/Pause
      if (e.code === "Space" && h.onPlayPause) {
        e.preventDefault();
        h.onPlayPause();
      }

      // Ctrl/Cmd + Z: Undo
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ" && !e.shiftKey && h.onUndo) {
        e.preventDefault();
        h.onUndo();
      }

      // Ctrl/Cmd + Shift + Z: Redo
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ" && e.shiftKey && h.onRedo) {
        e.preventDefault();
        h.onRedo();
      }

      // Ctrl/Cmd + C: Cut/Razor Tool (Context specific)
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyC" && h.onCut) {
        e.preventDefault();
        h.onCut();
      }

      // Ctrl/Cmd + S: Save
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyS" && h.onSave) {
        e.preventDefault();
        h.onSave();
      }

      // Ctrl/Cmd + D: Duplicate
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyD" && h.onDuplicate) {
        e.preventDefault();
        h.onDuplicate();
      }

      // Delete / Backspace
      if ((e.code === "Delete" || e.code === "Backspace") && !e.shiftKey && h.onDelete) {
        e.preventDefault();
        h.onDelete();
      }

      // Shift + Delete: Ripple Delete
      if ((e.code === "Delete" || e.code === "Backspace") && e.shiftKey && h.onRippleDelete) {
        e.preventDefault();
        h.onRippleDelete();
      }

      // Escape
      if (e.code === "Escape" && h.onEscape) {
        e.preventDefault();
        h.onEscape();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
}
