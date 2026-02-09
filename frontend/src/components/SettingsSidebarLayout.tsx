"use client";

import { SettingsSidebar } from "@/components/SettingsSidebar";
import {
  Sidebar,
  SidebarInset,
  SidebarProvider,
  SidebarRail,
} from "@/components/ui/sidebar";

type SettingsSidebarLayoutProps = {
  children: React.ReactNode
};

/**
 * 設定エリア用レイアウト: 設定用サイドバー + メイン領域。
 * /settings 配下で使用し、概要・プロフィール等の設定メニューを表示する。
 */
export function SettingsSidebarLayout({ children }: SettingsSidebarLayoutProps) {
  return (
    <SidebarProvider defaultOpen={true}>
      <Sidebar
        collapsible="icon"
        side="left"
        className="top-(--header-height,0px)! h-[calc(100svh-var(--header-height,0px))]!"
      >
        <SettingsSidebar />
        <SidebarRail />
      </Sidebar>
      <SidebarInset>{children}</SidebarInset>
    </SidebarProvider>
  );
}
