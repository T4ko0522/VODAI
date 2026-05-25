import { cookies } from "next/headers";
import { forbidden, unauthorized } from "next/navigation";

import { AuthedShell } from "@/components/AuthedShell";
import supabaseServer from "@/lib/supabase/server";

const HEADER_HEIGHT = "5.3rem";

export default async function AuthedLayout({
  children,
}: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("vodai_at")?.value;

  if (!accessToken) {
    unauthorized();
  }

  const supabase = supabaseServer();
  const { data, error } = await supabase.auth.getUser(accessToken);

  if (error || !data.user) {
    forbidden();
  }

  return (
    <AuthedShell headerHeight={HEADER_HEIGHT}>
      {children}
    </AuthedShell>
  );
}
