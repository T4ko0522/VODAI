import { AppSidebarLayout } from "@/components/AppSidebarLayout";

export const metadata = {
  title: "プロジェクト",
  description: "プロジェクト一覧と作成・管理",
};

export default function ProjectsLayout({
  children,
}: { children: React.ReactNode }) {
  return (
    <div className="size-full">
      <AppSidebarLayout>{children}</AppSidebarLayout>
    </div>
  );
}
