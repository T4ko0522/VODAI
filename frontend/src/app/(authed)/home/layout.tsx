import { AppSidebarLayout } from "@/components/AppSidebarLayout";

export default function HomeLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <AppSidebarLayout>{children}</AppSidebarLayout>;
}
