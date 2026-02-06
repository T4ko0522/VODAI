import Link from "next/link";
import { LogoIcon } from "@/components/icons";
import { ThemeToggle } from "@/components/ThemeToggle";
import { cn } from "@/lib/utils";

type HeaderLink = {
  label: string
  href: string
};

type HeaderBaseProps = {
  navLinks?: HeaderLink[]
  /** ロゴ横に表示する文字（指定時は navLinks の代わりに表示） */
  pathLabel?: string
  rightSlot?: React.ReactNode
  headerClassName?: string
  showThemeToggle?: boolean
  /** サイドバーと併用するときは "sticky" にしてコンテンツ領域内に収める */
  position?: "fixed" | "sticky"
};

export function HeaderBase({
  navLinks = [],
  pathLabel,
  rightSlot,
  headerClassName,
  showThemeToggle = true,
  position = "fixed",
}: HeaderBaseProps) {
  return (
    <header
      className={cn(
        "top-0 z-50 w-full transition-[background-color,box-shadow] duration-300 ease-out",
        position === "fixed" && "fixed left-0",
        position === "sticky" && "sticky",
        headerClassName,
      )}
    >
      <div className="flex w-full items-start justify-between px-8 py-3">
        <div className="flex items-start gap-5">
          <Link
            href="/"
            className="flex shrink-0 self-center rounded-md text-foreground no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label="VODAI"
          >
            <LogoIcon className="size-15" aria-hidden />
          </Link>
          {pathLabel != null
            ? (
                <span className="flex items-center pt-3.5 text-base text-muted-foreground" aria-current="location">
                  {pathLabel}
                </span>
              )
            : (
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
              )}
          {showThemeToggle
            ? (
                <div className="pt-0.5" aria-label="テーマ切替">
                  <ThemeToggle />
                </div>
              )
            : null}
        </div>

        <div className="flex items-center gap-4 pt-0.5">
          {rightSlot ?? <div className="h-10 w-48" aria-hidden />}
        </div>
      </div>
    </header>
  );
}
