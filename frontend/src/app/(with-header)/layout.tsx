import { Footer } from "@/components/Footer";
import { Header } from "@/components/Header";

export default function WithHeaderLayout({
  children,
}: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main className="mx-auto min-h-[calc(100vh-5rem)] max-w-5xl px-6 pt-20 pb-8">
        {children}
      </main>
      <Footer />
    </>
  );
}
