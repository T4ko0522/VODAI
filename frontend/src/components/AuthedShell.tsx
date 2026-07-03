"use client";

import { usePathname } from "next/navigation";
import { AuthedHeader } from "@/components/AuthedHeader";
import { Footer } from "@/components/Footer";

type AuthedShellProps = {
  children: React.ReactNode
  headerHeight: string
};

/**
 * 認証済みエリアのシェル。エディタ（/editor/*）ではヘッダー・フッターを出さない。
 *
 * pathname は `usePathname` で購読する。共有レイアウトはソフトナビゲーション時に
 * サーバー側で再レンダリングされず、middleware 由来の header 判定ではエディタへ
 * 遷移してもヘッダーが残ってしまう。クライアントで pathname を追うことで解決する。
 */
export function AuthedShell({ children, headerHeight }: AuthedShellProps) {
  const pathname = usePathname();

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
