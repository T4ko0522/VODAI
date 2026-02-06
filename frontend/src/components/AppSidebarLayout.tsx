"use client";

import { AppSidebar } from "@/components/AppSidebar";
import {
  Sidebar,
  SidebarInset,
  SidebarProvider,
  SidebarRail,
} from "@/components/ui/sidebar";

type AppSidebarLayoutProps = {
  children: React.ReactNode
};

/**
 * 認証エリア用レイアウト: 左サイドバー + メイン領域。
 * SidebarProvider でラップし、折りたたみ・モバイル対応を行う。
 */
export function AppSidebarLayout({ children }: AppSidebarLayoutProps) {
  return (
    <SidebarProvider defaultOpen={true}>
      <Sidebar
        collapsible="icon"
        side="left"
        className="top-(--header-height,0px)! h-[calc(100svh-var(--header-height,0px))]!"
      >
        <AppSidebar />
        <SidebarRail />
      </Sidebar>
      <SidebarInset>{children}</SidebarInset>
    </SidebarProvider>
  );
}
