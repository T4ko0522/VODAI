"use client";

import { BookOpen, CreditCard, FolderKanban, Home, MessageCircle, Palette, Settings, User } from "lucide-react";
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
  { label: "プロフィール", href: "/profile", icon: User },
  { label: "設定", href: "/settings", icon: Settings },
  { label: "外観", href: "/settings/appearance", icon: Palette },
] as const;

const secondaryNavItems = [
  { label: "ドキュメント", href: "/docs", icon: BookOpen },
  { label: "料金", href: "/pricing", icon: CreditCard },
  { label: "問い合わせ", href: "/contact", icon: MessageCircle },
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
            <SidebarMenu>
              {mainNavItems.map(({ label, href, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton asChild isActive={pathname === href} tooltip={label}>
                    <Link href={href}>
                      <Icon className="size-4 shrink-0" aria-hidden />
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
            <SidebarMenu>
              {secondaryNavItems.map(({ label, href, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton asChild isActive={pathname === href} tooltip={label}>
                    <Link href={href}>
                      <Icon className="size-4 shrink-0" aria-hidden />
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
