import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { AuthedHeader } from "@/components/AuthedHeader";
import { Footer } from "@/components/Footer";
import supabaseServer from "@/lib/supabase/server";

const HEADER_HEIGHT = "5.3rem";

export default async function AuthedLayout({
  children,
}: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("vodai_at")?.value;

  if (!accessToken) {
    redirect("/signin");
  }

  const supabase = supabaseServer();
  const { error } = await supabase.auth.getUser(accessToken);

  if (error) {
    redirect("/");
  }

  return (
    <div
      className="flex min-h-svh flex-col"
      style={{ "--header-height": HEADER_HEIGHT } as React.CSSProperties}
    >
      <AuthedHeader />
      <main className="w-full flex-1 px-6 pt-6 pb-8">
        {children}
      </main>
      <Footer />
    </div>
  );
}
