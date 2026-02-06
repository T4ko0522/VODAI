import { AuthedHeader } from "@/components/AuthedHeader";
import { Footer } from "@/components/Footer";

const HEADER_HEIGHT = "5.3rem";

export default function AuthedLayout({
  children,
}: { children: React.ReactNode }) {
  return (
    <div
      className="flex min-h-svh flex-col"
      style={{ "--header-height": HEADER_HEIGHT } as React.CSSProperties}
    >
      <AuthedHeader />
      <main className="mx-auto max-w-5xl flex-1 px-6 pt-6 pb-8">
        {children}
      </main>
      <Footer />
    </div>
  );
}
