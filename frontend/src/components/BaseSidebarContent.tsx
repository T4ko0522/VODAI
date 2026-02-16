"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import * as React from "react";
import { Ripple } from "@/components/motion/ripple";
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
} from "@/components/ui/sidebar";

const SIDEBAR_MENU_BUTTON_CLASS
  = "sidebar-active-bar px-4 py-6 text-xl data-[active=true]:relative [&>svg]:size-6";

/** サイドバー1項目の定義。各グループはこの配列。 */
export type SidebarNavItem = {
  label: string
  href: string
  icon: LucideIcon
  /** 未指定時は pathname === href。特別な一致条件がある場合のみ指定する。 */
  isActive?: (pathname: string, href: string) => boolean
};

export type BaseSidebarContentProps = {
  /**
   * ナビグループの配列。各要素は SidebarNavItem の配列。
   * 例: [メイン項目, サブ項目] で2グループ表示。
   */
  groups: ReadonlyArray<ReadonlyArray<SidebarNavItem>>
};

/**
 * 共通サイドバー中身。Sidebar の子として配置する。
 * グループごとに SidebarGroup を描画し、各項目は Ripple + Link で統一。
 */
export function BaseSidebarContent({ groups }: BaseSidebarContentProps) {
  const pathname = usePathname();

  return (
    <SidebarContent className="overflow-x-hidden">
      {groups.map((items, groupIndex) => (
        <React.Fragment key={items[0]?.href ?? `group-${groupIndex}`}>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu className="gap-2">
                {items.map(({ label, href, icon: Icon, isActive }) => (
                  <SidebarMenuItem key={href}>
                    <Ripple className="flex w-full items-center gap-3">
                      <SidebarMenuButton
                        asChild
                        isActive={
                          isActive ? isActive(pathname, href) : pathname === href
                        }
                        tooltip={label}
                        className={SIDEBAR_MENU_BUTTON_CLASS}
                      >
                        <Link href={href}>
                          <Icon
                            className="size-6 shrink-0"
                            strokeWidth={1.5}
                            aria-hidden
                          />
                          <span>{label}</span>
                        </Link>
                      </SidebarMenuButton>
                    </Ripple>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          {groupIndex < groups.length - 1 && <SidebarSeparator />}
        </React.Fragment>
      ))}
    </SidebarContent>
  );
}
