"use client";

import { BookOpen, CreditCard, FolderKanban, Home, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

/** 認証エリア用サイドバーのナビ項目 */
const mainNavItems = [
  { label: "ホーム", href: "/home", icon: Home },
  { label: "プロジェクト", href: "/projects", icon: FolderKanban },
  { label: "設定", href: "/settings", icon: Settings },
] as const;

const secondaryNavItems = [
  { label: "ドキュメント", href: "/docs", icon: BookOpen },
  { label: "料金", href: "/pricing", icon: CreditCard },
] as const;

/**
 * 認証済みレイアウト用サイドバー。
 * SidebarProvider + Sidebar の子として配置する。
 */
export function AppSidebar() {
  const pathname = usePathname();

  return (
    <>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-2">
              {mainNavItems.map(({ label, href, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === href}
                    tooltip={label}
                    className="sidebar-active-bar px-4 py-6 text-xl data-[active=true]:relative [&>svg]:size-6"
                  >
                    <Link href={href}>
                      <Icon className="size-6 shrink-0" strokeWidth={1.5} aria-hidden />
                      <span>{label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-2">
              {secondaryNavItems.map(({ label, href, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === href}
                    tooltip={label}
                    className="sidebar-active-bar px-4 py-6 text-xl data-[active=true]:relative [&>svg]:size-6"
                  >
                    <Link href={href}>
                      <Icon className="size-6 shrink-0" strokeWidth={1.5} aria-hidden />
                      <span>{label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </>
  );
}
