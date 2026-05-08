import type { Metadata } from "next";
import { AppSidebarLayout } from "@/components/AppSidebarLayout";

export const metadata: Metadata = {
  title: "ホーム — VODAI",
};

export default function HomeLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="size-full">
      <AppSidebarLayout>{children}</AppSidebarLayout>
    </div>
  );
}
