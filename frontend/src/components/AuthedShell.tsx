import { headers } from "next/headers";
import { AuthedHeader } from "@/components/AuthedHeader";
import { Footer } from "@/components/Footer";

type AuthedShellProps = {
  children: React.ReactNode
  headerHeight: string
};

/**
 * 認証済みエリアのシェル。エディタ（/editor/*）ではヘッダー・フッターを出さない。
 *
 * pathname は `usePathname` を使わず、middleware が付与する `x-pathname`
 * header から取得する。これによりこのシェル自体は Server Component に保てる。
 */
export async function AuthedShell({ children, headerHeight }: AuthedShellProps) {
  const headerStore = await headers();
  const pathname = headerStore.get("x-pathname") ?? "";

  if (pathname.startsWith("/editor")) {
    return <>{children}</>;
  }

  return (
    <div
      className="flex min-h-svh flex-col"
      style={{ "--header-height": headerHeight } as React.CSSProperties}
    >
      <AuthedHeader />
      <main className="w-full flex-1 px-6 pt-6 pb-8">
        {children}
      </main>
      <Footer />
    </div>
  );
}
