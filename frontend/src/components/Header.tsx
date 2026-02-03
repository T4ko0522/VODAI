"use client";

import { ChevronDown, LogOut } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { LogoIcon } from "@/components/icons";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { clearAuth } from "@/features/auth/authSlice";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

const headerNavLinks = [
  { label: "利用規約", href: "/terms" },
  { label: "プライバシーポリシー", href: "/privacy" },
  { label: "料金", href: "/pricing" },
  { label: "Docs", href: "/docs" },
  { label: "問い合わせ", href: "/contact" },
] as const;

/** 表示名またはメールからイニシャルを取得 */
function getInitial(displayName: string | null | undefined, email: string | null | undefined): string {
  const name = displayName ?? email ?? "";
  const trimmed = name.trim();
  if (!trimmed) {
    return "?";
  }
  return trimmed[0].toUpperCase();
}

/** イニシャル用の背景色（文字列から安定した色を算出） */
function getAvatarColor(str: string): string {
  const colors = [
    "bg-red-500",
    "bg-amber-500",
    "bg-emerald-500",
    "bg-cyan-500",
    "bg-blue-500",
    "bg-violet-500",
    "bg-pink-500",
  ];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

function useMounted(): boolean {
  return useSyncExternalStore(() => () => {}, () => true, () => false);
}

export function Header() {
  const dispatch = useAppDispatch();
  const { status, user, profile } = useAppSelector(s => s.auth);
  const mounted = useMounted();

  const handleSignOut = () => {
    dispatch(clearAuth());
  };

  const showAuthMenu = mounted && status === "authenticated" && user;
  const displayName = profile?.display_name ?? user?.user_metadata?.name ?? null;
  const avatarUrl = profile?.avatar_url ?? null;

  return (
    <header className="fixed top-0 left-0 z-50 w-full bg-transparent">
      <div className="flex w-full items-center justify-between px-6 py-3">
        {/* 左: ロゴ + ナビリンク */}
        <div className="flex items-center gap-30">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-md text-foreground no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label="VODAI ホーム"
          >
            <LogoIcon className="size-6" aria-hidden />
            <span className="text-lg font-semibold tracking-tight">VODAI</span>
          </Link>

          <nav className="flex items-center gap-4" aria-label="メインナビゲーション">
            {headerNavLinks.map(({ label, href }) => (
              <Link
                key={href}
                href={href}
                className="text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>

        {/* 右: 認証 + テーマ切替 */}
        <div className="flex items-center gap-3">
          {showAuthMenu
            ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="flex items-center gap-2 rounded-md p-1.5 transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      aria-label="アカウントメニュー"
                    >
                      {avatarUrl
                        ? (
                            <Image
                              src={avatarUrl}
                              alt=""
                              width={32}
                              height={32}
                              className="size-8 rounded-full object-cover"
                              unoptimized
                              aria-hidden
                            />
                          )
                        : (
                            <span
                              className={`flex size-8 items-center justify-center rounded-full text-sm font-medium text-white ${getAvatarColor(user.email ?? "?")}`}
                              aria-hidden
                            >
                              {getInitial(displayName, user.email)}
                            </span>
                          )}
                      <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-48">
                    <div className="px-2 py-1.5">
                      {displayName && (
                        <div className="max-w-[200px] truncate text-sm font-medium text-foreground">
                          {displayName}
                        </div>
                      )}
                      <div className="max-w-[200px] truncate text-sm text-muted-foreground">
                        {user.email}
                      </div>
                    </div>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={handleSignOut}>
                      <LogOut className="size-4" />
                      サインアウト
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            : (
                <>
                  <Button variant="ghost" size="sm" asChild>
                    <Link href="/signin">サインイン</Link>
                  </Button>
                  <Button size="sm" asChild>
                    <Link href="/signup">サインアップ</Link>
                  </Button>
                </>
              )}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
