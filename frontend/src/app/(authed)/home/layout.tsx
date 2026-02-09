import { AppSidebarLayout } from "@/components/AppSidebarLayout";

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
