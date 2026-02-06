import { AppSidebarLayout } from "@/components/AppSidebarLayout";

export default function ProfileLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <AppSidebarLayout>{children}</AppSidebarLayout>;
}
