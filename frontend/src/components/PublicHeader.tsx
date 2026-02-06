import Link from "next/link";
import { HeaderBase } from "@/components/HeaderBase";
import { Button } from "@/components/ui/button";

const publicHeaderNavLinks = [
  { label: "利用規約", href: "/terms" },
  { label: "プライバシーポリシー", href: "/privacy" },
  { label: "料金", href: "/pricing" },
  { label: "Docs", href: "/docs" },
  { label: "問い合わせ", href: "/contact" },
] as const;

export function PublicHeader() {
  return (
    <HeaderBase
      navLinks={[...publicHeaderNavLinks]}
      headerClassName="bg-background/90 shadow-sm backdrop-blur-md"
      rightSlot={(
        <>
          <Button
            variant="ghost"
            size="default"
            className="text-foreground hover:bg-muted hover:text-foreground"
            asChild
          >
            <Link href="/signin">サインイン</Link>
          </Button>
          <Button
            variant="outline"
            size="default"
            className="border-2 border-foreground text-foreground hover:bg-muted hover:text-foreground"
            asChild
          >
            <Link href="/signup">サインアップ</Link>
          </Button>
        </>
      )}
    />
  );
}
