"use client";

import { BookOpen, ChevronDown, CreditCard, FolderKanban, LogOut, MessageCircle, Palette, Settings, User } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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
import { cn } from "@/lib/utils";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

const guestHeaderNavLinks = [
  { label: "利用規約", href: "/terms" },
  { label: "プライバシーポリシー", href: "/privacy" },
  { label: "料金", href: "/pricing" },
  { label: "Docs", href: "/docs" },
  { label: "問い合わせ", href: "/contact" },
] as const;

const authenticatedHeaderNavLinks = [
  { label: "ホーム", href: "/" },
  { label: "料金", href: "/pricing" },
  { label: "Docs", href: "/docs" },
  { label: "問い合わせ", href: "/contact" },
] as const;

function useMounted(): boolean {
  return useSyncExternalStore(() => () => {}, () => true, () => false);
}

const SCROLL_THRESHOLD = 8;

function useScrolled(): boolean {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("scroll", cb, { passive: true });
      return () => window.removeEventListener("scroll", cb);
    },
    () => typeof window !== "undefined" && window.scrollY > SCROLL_THRESHOLD,
    () => false,
  );
}

/** リダイレクト先として許可するパス（相対パスのみ・現在が認証ページのときは "/"） */
function useRedirectParam(): string {
  const pathname = usePathname();
  if (!pathname || pathname === "/signin" || pathname === "/signup") {
    return "/";
  }
  return pathname;
}

export function Header() {
  const router = useRouter();
  const redirectTo = useRedirectParam();
  const dispatch = useAppDispatch();
  const { status, user, profile } = useAppSelector(s => s.auth);
  const mounted = useMounted();
  const scrolled = useScrolled();

  const handleSignOut = async () => {
    try {
      await fetch("/api/v1/auth/signout", {
        method: "POST",
        credentials: "include",
      });
    }
    finally {
      dispatch(clearAuth());
      router.push("/");
    }
  };

  const isAuthResolved = status !== "idle";
  const isAuthenticated = isAuthResolved && status === "authenticated" && !!user;
  const showAuthMenu = mounted && isAuthenticated;
  const showGuestActions = mounted && isAuthResolved && !isAuthenticated;
  const navLinks = isAuthenticated
    ? authenticatedHeaderNavLinks
    : isAuthResolved
      ? guestHeaderNavLinks
      : [];
  const userName = profile?.user_name ?? null;
  const displayName = profile?.display_name ?? user?.user_metadata?.name ?? null;
  const avatarUrl = profile?.avatar_url ?? user?.user_metadata?.avatar_url ?? null;
  const currentPlan = profile?.plan ?? "未設定";

  return (
    <header
      className={cn(
        "fixed top-0 left-0 z-50 w-full transition-[background-color,box-shadow] duration-300 ease-out",
        scrolled ? "bg-background/90 shadow-sm backdrop-blur-md" : "bg-transparent",
      )}
    >
      <div className="flex w-full items-start justify-between px-8 py-5">
        {/* 左: ロゴ + ナビリンク（ロゴ以外は上揃え） */}
        <div className="flex items-start gap-5">
          <Link
            href="/"
            className="flex shrink-0 self-center rounded-md text-foreground no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label="VODAI"
          >
            <LogoIcon className="size-15" aria-hidden />
          </Link>
          <nav className="flex items-center gap-6 pt-3.5" aria-label="メインナビゲーション">
            {navLinks.map(({ label, href }) => (
              <Link
                key={href}
                href={href}
                className="text-base text-foreground transition-colors hover:text-muted-foreground"
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="pt-0.5" aria-label="デバッグ: テーマ切替">
            <ThemeToggle />
          </div>
        </div>

        {/* 右: 認証 + テーマ切替（上揃え） */}
        <div className="flex items-center gap-4 pt-0.5">
          {showAuthMenu
            ? (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="group flex max-w-52 min-w-52 items-center justify-start gap-2.5 overflow-hidden rounded-md border border-transparent p-2 transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:rounded-b-none data-[state=open]:border-b-0 data-[state=open]:border-border data-[state=open]:bg-popover data-[state=open]:shadow-md"
                      aria-label="アカウントメニュー"
                    >
                      {avatarUrl
                        ? (
                            <Image
                              src={avatarUrl}
                              alt=""
                              width={40}
                              height={40}
                              className="size-10 shrink-0 rounded-full object-cover"
                              unoptimized
                              aria-hidden
                            />
                          )
                        : <span className="size-10 shrink-0" aria-hidden />}
                      <div className="flex min-w-0 flex-1 flex-col items-start justify-center gap-0">
                        {userName
                          ? (
                              <span className="w-full truncate text-left text-sm font-medium text-foreground" title={userName}>
                                {userName}
                              </span>
                            )
                          : null}
                        {displayName && displayName !== userName
                          ? (
                              <span className="hidden w-full max-w-full truncate text-left text-sm text-muted-foreground group-data-[state=open]:block" title={displayName}>
                                {displayName}
                              </span>
                            )
                          : null}
                      </div>
                      <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=open]:rotate-180" aria-hidden />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={0} className="min-w-52 rounded-t-none border-t-0">
                    <div className="px-2.5 py-2">
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        プラン:
                        {" "}
                        {currentPlan}
                      </div>
                    </div>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link href="/profile" className="flex items-center gap-2">
                        <User className="size-4" />
                        プロフィール
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/settings" className="flex items-center gap-2">
                        <Settings className="size-4" />
                        設定
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/projects" className="flex items-center gap-2">
                        <FolderKanban className="size-4" />
                        プロジェクト
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/settings/appearance" className="flex items-center gap-2">
                        <Palette className="size-4" />
                        外観
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem asChild>
                      <Link href="/docs" className="flex items-center gap-2">
                        <BookOpen className="size-4" />
                        ドキュメント
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/pricing" className="flex items-center gap-2">
                        <CreditCard className="size-4" />
                        料金
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <Link href="/contact" className="flex items-center gap-2">
                        <MessageCircle className="size-4" />
                        問い合わせ
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => void handleSignOut()}>
                      <LogOut className="size-4" />
                      サインアウト
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            : showGuestActions
              ? (
                  <>
                    <Button
                      variant="ghost"
                      size="default"
                      className="text-foreground hover:bg-muted hover:text-foreground"
                      asChild
                    >
                      <Link href={`/signin?redirect=${encodeURIComponent(redirectTo)}`}>サインイン</Link>
                    </Button>
                    <Button
                      variant="outline"
                      size="default"
                      className="border-2 border-foreground text-foreground hover:bg-muted hover:text-foreground"
                      asChild
                    >
                      <Link href={`/signup?redirect=${encodeURIComponent(redirectTo)}`}>サインアップ</Link>
                    </Button>
                  </>
                )
              : <div className="h-10 w-48" aria-hidden />}
        </div>
      </div>
    </header>
  );
}
