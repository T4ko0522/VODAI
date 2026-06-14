import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "嗜好設定 — VODAI",
};

export default function PreferencesLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <>{children}</>;
}
