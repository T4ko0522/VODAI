import { redirect } from "next/navigation";

/**
 * 設定のデフォルトはプロフィール。
 * /settings に来た場合は /settings/profile へリダイレクトする。
 */
export default function SettingsPage() {
  redirect("/settings/profile");
}
