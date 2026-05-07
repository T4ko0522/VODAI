import type { ReactNode } from "react";
import { Footer } from "@/components/Footer";
import { PublicHeader } from "@/components/PublicHeader";

export default function PublicLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <PublicHeader />
      {children}
      <Footer />
    </>
  );
}
