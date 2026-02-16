"use client";
import { ArrowLeftFromLine, PanelLeft } from "lucide-react";
import { memo } from "react";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { RedoIcon, UndoIcon } from "./icons";

export type EditorHeaderProps = {
  onBack: () => void
  onUndo: () => void
  onRedo: () => void
  onShowShortcuts: () => void
  canUndo: boolean
  canRedo: boolean
};

export const EditorHeader = memo(({
  onBack,
  onUndo,
  onRedo,
  onShowShortcuts,
  canUndo,
  canRedo,
}: EditorHeaderProps) => {
  const { toggleVisible, visible } = useSidebar();

  return (
    <TooltipProvider delayDuration={300}>
      <header className="z-40 flex h-12 shrink-0 items-center justify-between border-b border-(--border-default) bg-(--surface-0) px-4">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="rounded-md p-2 text-(--text-tertiary) transition-colors hover:bg-(--hover-overlay) hover:text-white"
            aria-label="Back"
          >
            <ArrowLeftFromLine className="size-4 shrink-0" />
          </button>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={toggleVisible}
                className="inline-flex aspect-square cursor-pointer items-center justify-center rounded-md bg-transparent p-2 text-(--text-tertiary) transition-colors hover:bg-(--hover-overlay) hover:text-white disabled:opacity-50"
              >
                {visible
                  ? (
                      <ArrowLeftFromLine className={cn("size-4 shrink-0")} />
                    )
                  : (
                      <PanelLeft className={cn("size-4 shrink-0")} />
                    )}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              {visible ? "Hide Sidebar" : "Show Sidebar"}
            </TooltipContent>
          </Tooltip>

          <span className="text-sm font-semibold tracking-wide text-white">Editor</span>

          <span className="rounded-full border border-(--border-emphasis) px-2 py-0.5 text-[10px] text-(--text-tertiary)">
            Beta V0.2
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Undo/Redo */}
          <div className="flex items-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={onUndo}
                  disabled={!canUndo}
                  className="rounded-lg p-2 text-(--text-tertiary) transition-colors hover:bg-(--hover-overlay) hover:text-white disabled:opacity-30"
                >
                  <UndoIcon className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Undo
                {" "}
                <span className="text-(--text-tertiary)">(⌘Z)</span>
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={onRedo}
                  disabled={!canRedo}
                  className="rounded-lg p-2 text-(--text-tertiary) transition-colors hover:bg-(--hover-overlay) hover:text-white disabled:opacity-30"
                >
                  <RedoIcon className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-xs">
                Redo
                {" "}
                <span className="text-(--text-tertiary)">(⌘⇧Z)</span>
              </TooltipContent>
            </Tooltip>
          </div>

          {/* Divider */}
          <div className="h-5 w-px bg-(--border-default)" />

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                onClick={onShowShortcuts}
                className="flex items-center gap-1.5 rounded-full border border-(--border-emphasis) px-3 py-1.5 text-xs text-(--text-secondary) transition-colors hover:border-(--border-strong) hover:text-white"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
                  <path d="M12 17h.01" />
                </svg>
                Learn
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-xs">
              Keyboard Shortcuts
            </TooltipContent>
          </Tooltip>
        </div>
      </header>
    </TooltipProvider>
  );
});

export default EditorHeader;
