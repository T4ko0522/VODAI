"use client";

import type * as React from "react";

import type { ReactNode } from "react";
import { useSidebar } from "@/components/ui/sidebar";

type SidebarPanelWrapperProps = {
  children: ReactNode
  isPanelOpen: boolean
  isCinemaMode: boolean
  sidebarWidth: number
  onResizeStart: (e: React.MouseEvent) => void
};

export function SidebarPanelWrapper({
  children,
  isPanelOpen,
  isCinemaMode,
  sidebarWidth,
  onResizeStart,
}: SidebarPanelWrapperProps) {
  const { visible } = useSidebar();

  // Don't render panel if sidebar is not visible, panel is closed, or in cinema mode
  if (!visible || !isPanelOpen || isCinemaMode) {
    return null;
  }

  return (
    <div
      className="relative flex shrink-0 flex-col border-r border-(--border-default) bg-(--surface-0)"
      style={{ width: sidebarWidth }}
    >
      {children}
      <div
        className="group absolute inset-y-0 right-0 w-1.5 cursor-ew-resize transition-colors hover:bg-(--accent-primary)/40 focus:bg-(--accent-primary)/40 active:bg-(--accent-primary)/40"
        onMouseDown={onResizeStart}

      >
        <div className="absolute inset-y-0 right-0 w-px bg-(--border-default) group-hover:bg-(--accent-primary)/60 group-focus:bg-(--accent-primary)/60 group-active:bg-(--accent-primary)/60" />
      </div>
    </div>
  );
}
