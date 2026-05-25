import { listPreferences, mapPreference } from "@v1/preferences/data/preferencesRepo";
import { cookies } from "next/headers";
import { PreferencesContainer } from "@/features/preferences/components/PreferencesContainer";
import supabaseServer from "@/lib/supabase/server";

export default async function PreferencesPage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get("vodai_at")!.value;
  const supabase = supabaseServer();
  const { data } = await supabase.auth.getUser(accessToken);
  const userId = data.user!.id;

  const now = new Date();
  const rows = await listPreferences(userId);
  const items = rows.map(row => mapPreference(row, now));

  return (
    <div className="flex w-full flex-col items-center">
      <div className="w-full space-y-6 px-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">嗜好設定</h1>
          <p className="mt-1 text-muted-foreground">AIが学習したあなたの編集嗜好を管理します。</p>
        </div>
        <PreferencesContainer initialItems={items} />
      </div>
    </div>
  );
}
