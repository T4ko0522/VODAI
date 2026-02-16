import type { Metadata } from "next";
import { AUTH_ACCESS_TOKEN_COOKIE } from "@v1/(lib)/authCookie";
import { getProjectById } from "@v1/projects/data/projectsRepo";
import { cookies } from "next/headers";
import supabaseServer from "@/lib/supabase/server";

type EditorLayoutProps = {
  children: React.ReactNode
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ projectId: string }>
}): Promise<Metadata> {
  const { projectId } = await params;
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(AUTH_ACCESS_TOKEN_COOKIE)?.value;

  if (!accessToken) {
    return { title: "Editor" };
  }

  const supabase = supabaseServer();
  const { data } = await supabase.auth.getUser(accessToken);
  const userId = data?.user?.id;

  if (!userId) {
    return { title: "Editor" };
  }

  const project = await getProjectById(userId, projectId);

  return {
    title: project?.title ?? "Editor",
  };
}

export default async function EditorProjectLayout({
  children,
}: EditorLayoutProps) {
  return <>{children}</>;
}
