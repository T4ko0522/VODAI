"use client";

import type * as React from "react";
import { memo, useMemo, useState } from "react";
import { KeyboardIcon } from "./icons";

type ShortcutsModalProps = {
  isOpen: boolean
  onClose: () => void
};

type ShortcutCategory = {
  name: string
  icon: React.ReactNode
  shortcuts: { key: string, desc: string }[]
};

const Kbd = memo(({ children }: { children: string }) => {
  if (children === "+") {
    return <span className="mx-0.5 text-(--text-muted)">+</span>;
  }
  return (
    <kbd className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-sm border border-(--border-default) bg-(--surface-1) px-1.5 font-mono text-[11px] text-(--text-secondary) shadow-sm">
      {children}
    </kbd>
  );
});

const ShortcutRow = memo(({ shortcut }: { shortcut: { key: string, desc: string } }) => {
  const keyParts = shortcut.key.split(" ").map((k, i) => ({ id: `${k}-${i}`, label: k }));

  return (
    <div className="group flex items-center justify-between rounded-lg px-3 py-2 transition-colors hover:bg-(--hover-overlay)">
      <span className="text-sm text-(--text-tertiary) transition-colors group-hover:text-(--text-secondary)">
        {shortcut.desc}
      </span>
      <span className="flex items-center gap-0.5">
        {keyParts.map(part => (
          <Kbd key={part.id}>{part.label}</Kbd>
        ))}
      </span>
    </div>
  );
});

export const ShortcutsModal = memo(({ isOpen, onClose }: ShortcutsModalProps) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const categories: ShortcutCategory[] = useMemo(
    () => [
      {
        name: "Playback",
        icon: (
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polygon points="5 3 19 12 5 21 5 3" />
          </svg>
        ),
        shortcuts: [
          { key: "Space", desc: "Play / Pause" },
          { key: "J", desc: "Rewind" },
          { key: "K", desc: "Stop" },
          { key: "L", desc: "Fast Forward" },
          { key: "Home", desc: "Go to Start" },
          { key: "End", desc: "Go to End" },
          { key: "← / →", desc: "Step Frame" },
          { key: "Shift + ← / →", desc: "Step 1 Second" },
        ],
      },
      {
        name: "Editing",
        icon: (
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
          </svg>
        ),
        shortcuts: [
          { key: "Cmd/Ctrl + Z", desc: "Undo" },
          { key: "Cmd/Ctrl + Shift + Z", desc: "Redo" },
          { key: "Cmd/Ctrl + D", desc: "Duplicate Clip" },
          { key: "Delete / Backspace", desc: "Delete Clip" },
          { key: "Shift + Delete", desc: "Ripple Delete" },
          { key: "C", desc: "Toggle Razor Tool" },
          { key: "S", desc: "Split at Playhead" },
          { key: "Cmd/Ctrl + A", desc: "Select All Clips" },
        ],
      },
      {
        name: "Navigation",
        icon: (
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="5 9 2 12 5 15" />
            <polyline points="9 5 12 2 15 5" />
            <polyline points="15 19 12 22 9 19" />
            <polyline points="19 9 22 12 19 15" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <line x1="12" y1="2" x2="12" y2="22" />
          </svg>
        ),
        shortcuts: [
          { key: "↑ / ↓", desc: "Select Clip Above/Below" },
          { key: "← / →", desc: "Select Previous/Next Clip" },
          { key: "Alt + ← / →", desc: "Nudge Clip" },
          { key: "Tab", desc: "Next Panel" },
          { key: "Shift + Tab", desc: "Previous Panel" },
        ],
      },
      {
        name: "Timeline",
        icon: (
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M3 9h18" />
            <path d="M3 15h18" />
            <path d="M9 3v18" />
          </svg>
        ),
        shortcuts: [
          { key: "Scroll", desc: "Horizontal Scroll" },
          { key: "Cmd/Ctrl + Scroll", desc: "Zoom Timeline" },
          { key: "= / -", desc: "Zoom In / Out" },
          { key: "Shift + Z", desc: "Fit Timeline to View" },
          { key: "\\", desc: "Toggle Snap" },
        ],
      },
      {
        name: "Views & Panels",
        icon: (
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="7" height="7" />
            <rect x="14" y="3" width="7" height="7" />
            <rect x="14" y="14" width="7" height="7" />
            <rect x="3" y="14" width="7" height="7" />
          </svg>
        ),
        shortcuts: [
          { key: "1", desc: "Media Panel" },
          { key: "2", desc: "Create Panel" },
          { key: "3", desc: "Storyboard Panel" },
          { key: "4", desc: "Inspector Panel" },
          { key: "5", desc: "Transitions Panel" },
          { key: "6", desc: "Settings Panel" },
          { key: "F", desc: "Toggle Fullscreen Preview" },
          { key: "?", desc: "Show Shortcuts" },
        ],
      },
      {
        name: "Export",
        icon: (
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
        ),
        shortcuts: [
          { key: "Cmd/Ctrl + E", desc: "Export Video" },
          { key: "Cmd/Ctrl + R", desc: "Render Preview" },
          { key: "Cmd/Ctrl + S", desc: "Save Project" },
          { key: "F", desc: "Save Current Frame" },
        ],
      },
    ],
    [],
  );

  const filteredCategories = useMemo(() => {
    if (!searchQuery.trim())
      return categories;

    const query = searchQuery.toLowerCase();
    return categories
      .map(cat => ({
        ...cat,
        shortcuts: cat.shortcuts.filter(
          s => s.desc.toLowerCase().includes(query) || s.key.toLowerCase().includes(query),
        ),
      }))
      .filter(cat => cat.shortcuts.length > 0);
  }, [categories, searchQuery]);

  if (!isOpen)
    return null;

  return (
    <div
      className="fixed inset-0 z-100 flex animate-in items-center justify-center bg-black/70 backdrop-blur-sm duration-200 fade-in"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-[700px] animate-in flex-col overflow-hidden rounded-xl border border-(--border-default) bg-(--surface-1) shadow-2xl duration-200 zoom-in-95"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="border-b border-(--border-default) bg-(--surface-0) px-6 py-4">
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-(--tertiary-muted) text-(--tertiary)">
                <KeyboardIcon className="size-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Keyboard Shortcuts</h3>
                <p className="text-xs text-(--text-muted)">Master the editor with these shortcuts</p>
              </div>
            </div>
            <button
              type="button"
              aria-label="ショートカット一覧を閉じる"
              onClick={onClose}
              className="rounded-lg p-2 text-(--text-muted) transition-colors hover:bg-(--hover-overlay) hover:text-white"
            >
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>

          {/* Search */}
          <div className="relative">
            <svg
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-(--text-muted)"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
            <input
              type="text"
              placeholder="Search shortcuts..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-(--border-default) bg-(--surface-2) py-2.5 pr-4 pl-10 text-sm text-(--text-secondary) transition-colors placeholder:text-(--text-muted) focus:border-(--tertiary) focus:outline-none"
            />
          </div>
        </div>

        {/* Category tabs */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-(--border-subtle) px-4 py-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => setActiveCategory(null)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              activeCategory === null
                ? "bg-(--tertiary-muted) text-(--tertiary)"
                : "text-(--text-muted) hover:bg-(--hover-overlay) hover:text-(--text-secondary)"
            }`}
          >
            All
          </button>
          {categories.map(cat => (
            <button
              key={cat.name}
              type="button"
              onClick={() => setActiveCategory(cat.name)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                activeCategory === cat.name
                  ? "bg-(--tertiary-muted) text-(--tertiary)"
                  : "text-(--text-muted) hover:bg-(--hover-overlay) hover:text-(--text-secondary)"
              }`}
            >
              {cat.icon}
              {cat.name}
            </button>
          ))}
        </div>

        {/* Shortcuts list */}
        <div className="flex-1 overflow-y-auto p-4 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {filteredCategories.length === 0
            ? (
                <div className="flex flex-col items-center justify-center py-12 text-(--text-muted)">
                  <svg
                    className="mb-3 size-12 opacity-50"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.35-4.35" />
                  </svg>
                  <p className="text-sm">
                    No shortcuts found for "
                    {searchQuery}
                    "
                  </p>
                </div>
              )
            : (
                <div className="space-y-6">
                  {filteredCategories
                    .filter(cat => activeCategory === null || cat.name === activeCategory)
                    .map(category => (
                      <div key={category.name}>
                        <div className="mb-2 flex items-center gap-2 px-1">
                          <span className="text-(--tertiary)">{category.icon}</span>
                          <h4 className="text-xs font-bold tracking-wider text-(--text-tertiary) uppercase">
                            {category.name}
                          </h4>
                          <div className="h-px flex-1 bg-(--border-subtle)" />
                        </div>
                        <div className="grid grid-cols-2 gap-x-4">
                          {category.shortcuts.map(shortcut => (
                            <ShortcutRow key={shortcut.desc} shortcut={shortcut} />
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-(--border-default) bg-(--surface-0) px-4 py-3">
          <p className="text-xs text-(--text-faint)">
            <span className="text-(--text-muted)">Tip:</span>
            {" "}
            Press
            <Kbd>?</Kbd>
            {" "}
            anytime to show shortcuts
          </p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-(--surface-3) px-4 py-2 text-xs font-medium text-(--text-secondary) transition-colors hover:bg-(--surface-4)"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
});

ShortcutsModal.displayName = "ShortcutsModal";
