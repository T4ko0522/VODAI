import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import supabaseServer from "@/lib/supabase/server";

export default async function NoHeaderLayout({
  children,
}: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("vodai_at")?.value;

  if (accessToken) {
    const supabase = supabaseServer();
    const { error } = await supabase.auth.getUser(accessToken);
    if (!error) {
      redirect("/");
    }
  }

  return <>{children}</>;
}
