"use client";

import type { SidebarNavItem } from "@/components/BaseSidebarContent";
import { BookOpen, CreditCard, FolderKanban, Home, Settings } from "lucide-react";
import { BaseSidebarContent } from "@/components/BaseSidebarContent";

/** 認証エリア用: メインナビ（設定のデフォルトはプロフィール） */
const mainNavItems: ReadonlyArray<SidebarNavItem> = [
  {
    label: "ホーム",
    href: "/home",
    icon: Home,
    isActive: (pathname, href) =>
      pathname === "/" || pathname === href,
  },
  {
    label: "プロジェクト",
    href: "/projects",
    icon: FolderKanban,
  },
  {
    label: "設定",
    href: "/settings/profile",
    icon: Settings,
    isActive: pathname => pathname.startsWith("/settings"),
  },
];

/** 認証エリア用: サブナビ */
const secondaryNavItems: ReadonlyArray<SidebarNavItem> = [
  { label: "ドキュメント", href: "/docs", icon: BookOpen },
  { label: "料金", href: "/pricing", icon: CreditCard },
];

/**
 * 認証済みレイアウト用サイドバー。
 * SidebarProvider + Sidebar の子として配置する。
 */
export function AppSidebar() {
  return (
    <BaseSidebarContent groups={[mainNavItems, secondaryNavItems]} />
  );
}
