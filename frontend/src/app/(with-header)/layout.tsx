import { ExampleHeader } from "@/components/ExampleHeader";

export default function WithHeaderLayout({
  children,
}: { children: React.ReactNode }) {
  return (
    <>
      <ExampleHeader />
      <main className="mx-auto max-w-5xl px-6 pt-20">{children}</main>
    </>
  );
}
