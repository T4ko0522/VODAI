import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const revalidate = 0;

/**
 * ルート "/" のゲート。
 * Supabase の access token Cookie の有無で /home か /landing に
 * サーバー側でリダイレクトする。空白表示にせず必ず行き先がある状態にする。
 */
export default async function GatePage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("vodai_at")?.value;
  redirect(accessToken ? "/home" : "/landing");
}
