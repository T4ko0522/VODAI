import type { SidebarNavItem } from "@/components/BaseSidebarContent";
import { Brain, CreditCard, HardDrive, Home, Palette, User } from "lucide-react";
import { BaseSidebarContent } from "@/components/BaseSidebarContent";

/** ホームへ戻る（線で区切って別ブロックとして表示） */
const backNavItems: ReadonlyArray<SidebarNavItem> = [
  { label: "ホームへ戻る", href: "/home", icon: Home },
];

/** 設定エリア用サイドバーのナビ項目（デフォルトはプロフィール） */
const settingsNavItems: ReadonlyArray<SidebarNavItem> = [
  { label: "プロフィール", href: "/settings/profile", icon: User },
  { label: "外観", href: "/settings/appearance", icon: Palette },
  { label: "嗜好", href: "/settings/preferences", icon: Brain },
  { label: "請求", href: "/settings/billing", icon: CreditCard },
  { label: "ストレージ", href: "/settings/storage", icon: HardDrive },
];

/**
 * 設定ページ用サイドバー。
 * /settings 配下でのみ表示し、ホームへ戻る＋設定メニュー（プロフィール等）を線で区切って表示する。
 */
export function SettingsSidebar() {
  return <BaseSidebarContent groups={[backNavItems, settingsNavItems]} />;
}
