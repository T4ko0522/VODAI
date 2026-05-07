import type { Metadata } from "next";
import { Check } from "lucide-react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "料金 | VODAI",
  description:
    "VODAI の料金プラン。Free / Plus / Pro の 3 プランを準備中。個人で試す方からチームでの本格利用まで段階的にカバーします。",
};

type Plan = {
  name: string
  tagline: string
  priceLabel: string
  priceNote: string
  features: string[]
  cta: { label: string, href: string }
  highlighted?: boolean
  badge?: string
};

const plans: Plan[] = [
  {
    name: "Free",
    tagline: "まず触って確かめたい方へ",
    priceLabel: "¥0",
    priceNote: "/ 月",
    features: [
      "月数本までの動画編集",
      "基本的な LLM 対話編集",
      "自動文字起こし・シーン検出",
      "標準キューでのレンダリング",
    ],
    cta: { label: "無料で始める", href: "/signup" },
  },
  {
    name: "Plus",
    tagline: "個人クリエイター向け",
    priceLabel: "準備中",
    priceNote: "",
    features: [
      "Free のすべての機能",
      "編集嗜好の学習をフル活用",
      "優先キューでのレンダリング",
      "感情検出による自動演出提案",
      "拡張プリセットライブラリ",
    ],
    cta: { label: "リリース通知を受け取る", href: "/contact" },
    highlighted: true,
    badge: "人気",
  },
  {
    name: "Pro",
    tagline: "チーム・プロフェッショナル向け",
    priceLabel: "準備中",
    priceNote: "",
    features: [
      "Plus のすべての機能",
      "最高優先キュー",
      "複数席でのチーム利用",
      "商用利用・ライセンス対応",
      "優先サポート",
    ],
    cta: { label: "問い合わせる", href: "/contact" },
  },
];

export default function PricingPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-16 px-6 pt-28 pb-20">
      <section className="space-y-6 text-center">
        <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
          Pricing
        </p>
        <h1 className="text-4xl/tight font-semibold md:text-5xl/tight">
          シンプルな 3 プラン
        </h1>
        <p className="mx-auto max-w-2xl text-lg text-muted-foreground">
          まずは Free
          で試して、必要に応じてアップグレード。具体的な金額と上限は現在準備中です。
        </p>
      </section>

      <section className="grid gap-6 md:grid-cols-3">
        {plans.map(plan => (
          <article
            key={plan.name}
            className={cn(
              "flex flex-col gap-6 rounded-2xl border p-8",
              plan.highlighted
                ? "border-primary shadow-lg"
                : "border-border/70",
            )}
          >
            <header className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-semibold">{plan.name}</h2>
                {plan.badge != null && (
                  <Badge variant="default">{plan.badge}</Badge>
                )}
              </div>
              <p className="text-base text-muted-foreground">{plan.tagline}</p>
            </header>

            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-semibold">{plan.priceLabel}</span>
              {plan.priceNote !== "" && (
                <span className="text-base text-muted-foreground">
                  {plan.priceNote}
                </span>
              )}
            </div>

            <ul className="flex flex-1 flex-col gap-3">
              {plan.features.map(feature => (
                <li key={feature} className="flex items-start gap-3 text-base">
                  <Check
                    className="mt-0.5 size-5 shrink-0 text-primary"
                    aria-hidden
                  />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>

            <Button
              size="lg"
              variant={plan.highlighted ? "default" : "outline"}
              asChild
            >
              <Link href={plan.cta.href}>{plan.cta.label}</Link>
            </Button>
          </article>
        ))}
      </section>

      <section className="rounded-2xl border border-border/70 bg-muted/30 p-8 text-center">
        <h2 className="text-xl font-semibold">料金の確定情報はこれから順次公開します</h2>
        <p className="mt-3 text-base text-muted-foreground">
          上記プランの構成・上限・価格は調整中です。最新情報を希望する方は
          <Link href="/contact" className="ml-1 underline underline-offset-4">
            問い合わせフォーム
          </Link>
          からご連絡ください。
        </p>
      </section>
    </main>
  );
}
