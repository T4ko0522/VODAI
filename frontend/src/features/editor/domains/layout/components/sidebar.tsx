"use client";

import type { ComponentType, DragEvent } from "react";
import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { Activity, FileCode, FolderClosed, GitCompareArrows, LayoutList, Music, Settings, Star, Type } from "lucide-react";
import Link from "next/link";
import { memo, useCallback, useState } from "react";
import { LogoIcon } from "@/components/icons";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export type SidebarView
  = "media"
    | "audio"
    | "text"
    | "presets"
    | "favorites"
    | "files"
    | "sourceControl"
    | "analysis"
    | "settings";

export type EditorSidebarProps
  = {
    activeView: SidebarView
    isPanelOpen: boolean
    onViewChange: (view: SidebarView) => void
    onTogglePanel: () => void
    /** メディアアイコンへのファイルドロップ時のコールバック */
    onMediaFileDrop?: (file: File) => void
  };

// --- Config (single source of truth) ---

type NavItemConfig = {
  id: SidebarView
  icon: ComponentType<{ className?: string }>
  label: string
  shortcut?: string
};

const SIDEBAR_NAV_ITEMS: NavItemConfig[] = [
  { id: "files", icon: FileCode, label: "ファイル", shortcut: "1" },
  { id: "sourceControl", icon: GitCompareArrows, label: "ソース管理", shortcut: "2" },
  { id: "media", icon: FolderClosed, label: "メディア", shortcut: "3" },
  { id: "audio", icon: Music, label: "オーディオ", shortcut: "4" },
  { id: "text", icon: Type, label: "フォント", shortcut: "5" },
  { id: "presets", icon: LayoutList, label: "プリセット", shortcut: "6" },
  { id: "favorites", icon: Star, label: "お気に入り", shortcut: "7" },
  { id: "analysis", icon: Activity, label: "分析", shortcut: "8" },
  { id: "settings", icon: Settings, label: "設定", shortcut: "9" },
];

// --- Presentational: 1 nav item (no state, click via onSelect) ---

type SidebarNavItemProps = {
  icon: ComponentType<{ className?: string }>
  label: string
  shortcut?: string
  isActive: boolean
  isCollapsed: boolean
  onSelect: () => void
  /** ファイルドロップを受け付ける場合のコールバック */
  onFileDrop?: (file: File) => void
};

function SidebarNavItem({
  icon: Icon,
  label,
  shortcut,
  isActive,
  isCollapsed,
  onSelect,
  onFileDrop,
}: SidebarNavItemProps) {
  const [isDragOver, setIsDragOver] = useState(false);

  const handleDragOver = useCallback((e: DragEvent) => {
    if (!onFileDrop)
      return;
    if (!e.dataTransfer.types.includes("Files"))
      return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    setIsDragOver(true);
  }, [onFileDrop]);

  const handleDragLeave = useCallback(() => {
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback((e: DragEvent) => {
    if (!onFileDrop)
      return;
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) {
      onFileDrop(file);
    }
  }, [onFileDrop]);

  return (
    <SidebarMenuItem>
      <TooltipPrimitive.Root>
        <TooltipTrigger asChild>
          <SidebarMenuButton
            type="button"
            onClick={onSelect}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            isActive={isActive}
            aria-label={label}
            className={cn(
              "group/sidebar-item flex h-auto flex-col items-center justify-center gap-0.5 rounded-md py-2 text-[10px] leading-tight font-semibold",
              "hover:bg-transparent focus:bg-transparent active:bg-transparent data-[active=true]:bg-transparent",
              isDragOver && "rounded-lg ring-2 ring-(--accent-primary) ring-inset",
            )}
          >
            <span
              className={cn(
                "rounded-md p-1.5 transition-colors group-hover/sidebar-item:bg-(--hover-overlay)",
                isActive && "bg-(--hover-overlay)",
                isDragOver && "bg-(--accent-primary)/20",
              )}
            >
              <Icon
                className={cn(
                  "size-4 shrink-0",
                  isActive ? "text-primary" : "text-(--text-tertiary) group-hover/sidebar-item:text-primary/70",
                  isDragOver && "text-(--accent-primary)",
                )}
              />
            </span>
            <span className={cn(isActive ? "text-primary" : "text-(--text-tertiary)", isDragOver && "text-(--accent-primary)")}>{label}</span>
          </SidebarMenuButton>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={8} hidden={!isCollapsed}>
          <p>
            {label}
            {shortcut != null && (
              <span className="ml-2 text-(--text-muted)">
                (
                {shortcut}
                )
              </span>
            )}
          </p>
        </TooltipContent>
      </TooltipPrimitive.Root>
    </SidebarMenuItem>
  );
}

// --- Container: nav list + sidebar context ---

function EditorSidebarInner({ activeView, isPanelOpen, onViewChange, onTogglePanel, onMediaFileDrop }: EditorSidebarProps) {
  const { state } = useSidebar();
  const isCollapsed = state === "collapsed";

  const handleItemSelect = useCallback(
    (id: SidebarView) => {
      if (activeView === id)
        onTogglePanel();
      else
        onViewChange(id);
    },
    [activeView, onViewChange, onTogglePanel],
  );

  return (
    <Sidebar collapsible="icon" className="shrink-0 border-r border-(--border-default)">
      <SidebarHeader
        className={cn(
          "flex h-[72px] flex-row justify-center p-2 pt-6",
          isCollapsed && "h-auto p-2 pt-4 pb-0",
        )}
      >
        <Link className="relative inline-flex size-10 items-center justify-center" href="/" aria-label="ホーム">
          <span className="flex size-full items-center justify-center object-contain drop-shadow-md md:drop-shadow-none [&_path]:transition-[d] [&_path]:duration-[3s]">
            <LogoIcon className="size-8 shrink-0" />
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent className="flex w-full flex-1 flex-col items-center px-0">
        <SidebarGroup className="w-full p-0">
          <SidebarGroupContent className="w-full">
            <SidebarMenu className="flex w-full flex-col items-center gap-2">
              {SIDEBAR_NAV_ITEMS.map(item => (
                <SidebarNavItem
                  key={item.id}
                  icon={item.icon}
                  label={item.label}
                  shortcut={item.shortcut}
                  isActive={activeView === item.id && isPanelOpen}
                  isCollapsed={isCollapsed}
                  onSelect={() => handleItemSelect(item.id)}
                  onFileDrop={item.id === "media" ? onMediaFileDrop : undefined}
                />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}

// --- Public component ---

function EditorSidebarComponent(props: EditorSidebarProps) {
  return (
    <TooltipProvider delayDuration={300}>
      <EditorSidebarInner {...props} />
    </TooltipProvider>
  );
}

export const EditorSidebar = memo(EditorSidebarComponent);

export default EditorSidebar;
