"use client";

import Link from "next/link";
import { LogoIcon } from "@/components/icons";

const footerLinks = [
  { label: "利用規約", href: "/terms" },
  { label: "プライバシーポリシー", href: "/privacy" },
  { label: "お問い合わせ", href: "/contact" },
] as const;

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer
      className="border-t border-border bg-muted/30"
      role="contentinfo"
      aria-label="サイトフッター"
    >
      <div className="mx-auto max-w-6xl px-6 py-8">
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 rounded-md text-muted-foreground no-underline transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
            aria-label="VODAI ホーム"
          >
            <LogoIcon className="size-5" aria-hidden />
            <span className="font-semibold tracking-tight">VODAI</span>
          </Link>

          <nav aria-label="フッターナビゲーション">
            <ul className="flex flex-wrap items-center justify-center gap-6">
              {footerLinks.map(({ label, href }) => (
                <li key={label}>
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
        </div>

        <p
          className="mt-6 text-center text-sm text-muted-foreground"
          suppressHydrationWarning
        >
          ©
          {" "}
          {year}
          {" VODAI. All rights reserved."}
        </p>
      </div>
    </footer>
  );
}
