import { AppearanceClient } from "./AppearanceClient";

export const metadata = {
  title: "外観",
  description: "テーマや表示の外観を設定します。",
};

export default function AppearancePage() {
  return <AppearanceClient />;
}
