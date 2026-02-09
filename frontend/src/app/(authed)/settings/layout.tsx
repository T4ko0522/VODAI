import { SettingsSidebarLayout } from "@/components/SettingsSidebarLayout";

export default function SettingsLayout({
  children,
}: { children: React.ReactNode }) {
  return (
    <div className="size-full">
      <SettingsSidebarLayout>{children}</SettingsSidebarLayout>
    </div>
  );
}
