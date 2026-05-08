import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "プロフィール設定 — VODAI",
};

export default function ProfileLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <>{children}</>;
}
