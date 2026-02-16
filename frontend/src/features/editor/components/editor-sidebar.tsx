"use client";

import type * as React from "react";

import Link from "next/link";
import { memo } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { GridIcon, InfoIcon, LogoIcon, SettingsIcon, TransitionIcon } from "./icons";
import { UserMenu } from "./user-menu";

export type SidebarView = "library" | "settings" | "transitions" | "inspector";

export type EditorSidebarProps = {
  activeView: SidebarView
  isPanelOpen: boolean
  onViewChange: (view: SidebarView) => void
  onTogglePanel: () => void
};

const SIDEBAR_ITEMS: {
  id: SidebarView
  icon: React.FC<{ className?: string }>
  label: string
  miniLabel: string
  shortcut?: string
}[] = [
  { id: "library", icon: GridIcon, label: "Library", miniLabel: "Library", shortcut: "1" },
  { id: "transitions", icon: TransitionIcon, label: "Transitions", miniLabel: "Effects", shortcut: "2" },
  { id: "inspector", icon: InfoIcon, label: "Inspector", miniLabel: "Details", shortcut: "3" },
  { id: "settings", icon: SettingsIcon, label: "Settings", miniLabel: "Config", shortcut: "4" },
];

function EditorSidebarInner({ activeView, isPanelOpen, onViewChange, onTogglePanel }: EditorSidebarProps) {
  const { state } = useSidebar();
  const isCollapsed = state === "collapsed";

  return (
    <Sidebar collapsible="icon" className="border-r border-(--border-default)">
      <SidebarHeader
        className={cn(
          "flex h-[88px] flex-row justify-start p-4 pt-8",
          isCollapsed && "relative inline-block h-auto w-full max-w-28 p-2 pt-4 pb-0",
        )}
      >
        <Link className="relative inline-block h-auto w-full max-w-28 p-2" href="/">
          <span
            className={cn(
              "flex size-full items-center justify-center object-contain drop-shadow-md md:drop-shadow-none [&_path]:transition-[d] [&_path]:duration-[3s]",
            )}
          >
            <LogoIcon className="size-7 shrink-0" />
          </span>
        </Link>
      </SidebarHeader>

      <SidebarContent className="px-0">
        <SidebarGroup className="p-0">
          <SidebarGroupContent>
            <div className="mb-2 flex justify-center">
              <UserMenu />
            </div>

            <SidebarMenu className="flex flex-col gap-[10px]">
              {SIDEBAR_ITEMS.map(({ id, icon: Icon, label, miniLabel, shortcut }) => {
                const isActive = activeView === id && isPanelOpen;
                return (
                  <SidebarMenuItem key={id} className={cn("p-0")}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <SidebarMenuButton
                          onClick={() => {
                            if (activeView === id) {
                              onTogglePanel();
                            }
                            else {
                              onViewChange(id);
                            }
                          }}
                          isActive={isActive}
                          className={cn(
                            !isCollapsed && "flex h-10 items-center gap-3 rounded-md px-3 transition-colors",

                            isCollapsed
                            && "group/sidebar-item flex h-auto flex-col items-center justify-center gap-[2px] p-0 text-center text-[11px] leading-[16px] font-semibold hover:bg-transparent focus:bg-transparent active:bg-transparent data-[active=true]:bg-transparent",
                          )}
                        >
                          <div
                            className={cn(
                              "rounded-md p-1.5 transition-colors group-hover/sidebar-item:bg-(--hover-overlay)",
                              isActive && "bg-(--hover-overlay)",
                            )}
                          >
                            <Icon
                              className={cn(
                                "size-4 shrink-0",
                                isActive ? "text-primary" : "text-(--text-tertiary) group-hover/sidebar-item:text-primary/70",
                              )}
                            />
                          </div>
                          {isCollapsed && (
                            <span className={cn(isActive ? "text-primary" : "text-(--text-tertiary)")}>
                              {miniLabel}
                            </span>
                          )}
                          {!isCollapsed && (
                            <span
                              className={cn(
                                "text-sm",
                                isActive ? "font-medium text-primary" : "text-(--text-tertiary)",
                              )}
                            >
                              {label}
                            </span>
                          )}
                        </SidebarMenuButton>
                      </TooltipTrigger>
                      <TooltipContent side="right" sideOffset={8} hidden={!isCollapsed}>
                        <p>
                          {label}
                          {shortcut && (
                            <span className="ml-2 text-(--text-muted)">
                              (
                              {shortcut}
                              )
                            </span>
                          )}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="mt-auto border-t border-(--border-default) p-3">
        {!isCollapsed && (
          <div className="text-xs text-(--text-muted)">
            <span className="font-medium text-white">∞</span>
            {" "}
            Credits
          </div>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}

export const EditorSidebar = memo((props: EditorSidebarProps) => {
  return (
    <TooltipProvider delayDuration={300}>
      <EditorSidebarInner {...props} />
    </TooltipProvider>
  );
});

export default EditorSidebar;
