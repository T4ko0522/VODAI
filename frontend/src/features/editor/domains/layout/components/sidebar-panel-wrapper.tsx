"use client";

import type * as React from "react";
import type { ReactNode } from "react";
import { useSidebar } from "@/components/ui/sidebar";

/**
 * エディタ左サイドバー右隣の「パネル領域」ラッパー。
 * 表示条件: サイドバーが開いている & パネルが開いている & シネマモードでない。
 * リサイズハンドルは右端に1つだけ持つ。
 */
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
  const { open: isSidebarOpen } = useSidebar();

  if (!isSidebarOpen || !isPanelOpen || isCinemaMode) {
    return null;
  }

  return (
    <div
      className="relative flex h-full min-h-0 shrink-0 flex-col overflow-y-auto border-r border-(--border-default) bg-(--surface-0)"
      style={{ width: sidebarWidth }}
    >
      {children}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="パネル幅を変更"
        className="group absolute inset-y-0 right-0 w-1.5 cursor-ew-resize transition-colors hover:bg-(--accent-primary)/40 focus:bg-(--accent-primary)/40 active:bg-(--accent-primary)/40"
        onMouseDown={onResizeStart}
      >
        <div className="absolute inset-y-0 right-0 w-px bg-(--border-default) group-hover:bg-(--accent-primary)/60 group-focus:bg-(--accent-primary)/60 group-active:bg-(--accent-primary)/60" />
      </div>
    </div>
  );
}
