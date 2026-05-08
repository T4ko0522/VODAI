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

/**
 * サイドバー1項目の定義。各グループはこの配列。
 *
 * activeness 判定はシリアライズ可能な data shape にする
 * （Server Component の親から navItems を渡せるようにするため）。
 *
 * - 既定: `pathname === href` で active
 * - `activePrefix` 指定: `pathname.startsWith(activePrefix)` で active
 * - `alsoActiveOn` 指定: その配列内のパスとも一致したら active
 */
export type SidebarNavItem = {
  label: string
  href: string
  icon: LucideIcon
  activePrefix?: string
  alsoActiveOn?: ReadonlyArray<string>
};

function isItemActive(pathname: string, item: SidebarNavItem): boolean {
  if (item.activePrefix && pathname.startsWith(item.activePrefix)) {
    return true;
  }
  if (item.alsoActiveOn?.includes(pathname)) {
    return true;
  }
  return pathname === item.href;
}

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
        // groups は consumer 側に静的定義された ReadonlyArray のため
        // 並び替えは発生しない。groupIndex を key にしても安定する。
        // eslint-disable-next-line react/no-array-index-key
        <React.Fragment key={groupIndex}>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu className="gap-2">
                {items.map((item) => {
                  const { label, href, icon: Icon } = item;
                  return (
                    <SidebarMenuItem key={href}>
                      <Ripple className="flex w-full items-center gap-3">
                        <SidebarMenuButton
                          asChild
                          isActive={isItemActive(pathname, item)}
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
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          {groupIndex < groups.length - 1 && <SidebarSeparator />}
        </React.Fragment>
      ))}
    </SidebarContent>
  );
}
