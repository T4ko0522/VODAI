"use client";

import Link from "next/link";
import { GitHubIcon, LogoIcon } from "@/components/icons";

const GITHUB_URL = "https://github.com/T4ko0522/VODAI";

const footerLinks = [
  { label: "利用規約", href: "/terms" },
  { label: "プライバシーポリシー", href: "/privacy" },
  { label: "問い合わせ", href: "/contact" },
] as const;

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer
      className="border-t border-border bg-muted/50 dark:bg-muted/30"
      role="contentinfo"
      aria-label="サイトフッター"
    >
      <div className="mx-auto max-w-6xl px-8 py-10">
        <div className="flex flex-col items-center gap-8 sm:flex-row sm:items-center sm:justify-between">
          <Link
            href="/"
            className="flex items-center gap-3 rounded-md text-foreground no-underline transition-colors hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none sm:justify-start"
            aria-label="VODAI ホーム"
          >
            <LogoIcon className="size-18 shrink-0" aria-hidden />
            <div className="flex flex-col gap-y-0.5">
              <span className="text-lg font-semibold tracking-tight">VODAI</span>
              <p
                className="text-sm whitespace-nowrap text-muted-foreground"
                suppressHydrationWarning
              >
                {`© ${year} VODAI. All rights reserved.`}
              </p>
            </div>
          </Link>

          <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 sm:justify-end">
            <nav aria-label="フッターナビゲーション">
              <ul className="flex flex-wrap items-center gap-x-8 gap-y-2">
                {footerLinks.map(({ label, href }) => (
                  <li key={href}>
                    <Link
                      href={href}
                      className="rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
                    >
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              aria-label="VODAI の GitHub リポジトリを開く"
            >
              <GitHubIcon className="size-8" aria-hidden />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
