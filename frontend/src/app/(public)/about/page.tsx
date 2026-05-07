import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "VODAIとは | VODAI",
  description:
    "VODAI は使うほどに自分専用の編集者へ育つ動画編集 Web アプリです。Remotion × React × LLM で、対話による編集と嗜好学習による自動提案を組み合わせます。",
};

export default function AboutPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-20 px-6 pt-28 pb-20">
      <section className="space-y-6">
        <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
          About VODAI
        </p>
        <h1 className="text-4xl/tight font-semibold md:text-5xl/tight">
          使うほどに、
          <br />
          自分専用の編集者へ。
        </h1>
        <p className="max-w-2xl text-lg text-muted-foreground">
          VODAI は、対話と学習で動画編集の作業時間を圧縮する Web
          アプリケーションです。基本的な編集機能を使うだけで、AI
          があなたの編集嗜好を継続的に学び、提案精度を高めていきます。
        </p>
        <p className="max-w-2xl text-lg font-medium">
          目指すのは、
          <span className="text-primary">「編集しなくていい編集ツール」</span>
          。
        </p>
      </section>

      <section className="space-y-6">
        <h2 className="text-2xl font-semibold md:text-3xl">解こうとしている課題</h2>
        <div className="grid gap-6 md:grid-cols-3">
          <article className="rounded-xl border border-border/70 p-6">
            <h3 className="text-base font-semibold">繰り返し作業の負担</h3>
            <p className="mt-3 text-base text-muted-foreground">
              カット、字幕、トランジション。同じ判断を毎回ゼロから繰り返している。
            </p>
          </article>
          <article className="rounded-xl border border-border/70 p-6">
            <h3 className="text-base font-semibold">嗜好の伝達コスト</h3>
            <p className="mt-3 text-base text-muted-foreground">
              「自分のテンポ」を AI
              に伝えるには毎回プロンプトを書き直す必要がある。
            </p>
          </article>
          <article className="rounded-xl border border-border/70 p-6">
            <h3 className="text-base font-semibold">ツール習熟のコスト</h3>
            <p className="mt-3 text-base text-muted-foreground">
              プロ向け NLE は学習コストが高く、誰もが扱えるわけではない。
            </p>
          </article>
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="text-2xl font-semibold md:text-3xl">アプローチ</h2>
        <div className="grid gap-6 md:grid-cols-2">
          <article className="rounded-xl border border-border/70 p-6">
            <h3 className="text-base font-semibold">Remotion × React</h3>
            <p className="mt-3 text-base text-muted-foreground">
              タイムラインを React
              コードで表現し、クライアントで即時プレビュー。会話 → 変更 → 確認
              のループが高速に回ります。
            </p>
          </article>
          <article className="rounded-xl border border-border/70 p-6">
            <h3 className="text-base font-semibold">LLM が編集方針を策定</h3>
            <p className="mt-3 text-base text-muted-foreground">
              意図理解と方針策定は LLM が担い、Remotion 用 React
              コードはコード生成エージェントが組み立てます。
            </p>
          </article>
        </div>
      </section>

      <section className="space-y-6">
        <h2 className="text-2xl font-semibold md:text-3xl">育つ編集体験</h2>
        <div className="rounded-2xl border border-border/70 bg-muted/30 p-8">
          <p className="text-lg">
            対話の指示内容、提案の採用 / 却下、手動での微調整パターン。
            <br />
            VODAI はこれらを観察し、
            <strong className="font-semibold">編集嗜好プロファイル</strong>
            として蓄積します。
          </p>
          <p className="mt-4 text-base text-muted-foreground">
            使い続けるほど提案の精度は上がり、最終的には素材を渡すだけで好みの編集ドラフトが出来上がる
            — そんな未来を実装中です。
          </p>
        </div>
      </section>

      <section className="flex flex-col items-start gap-4 rounded-2xl border border-border/70 p-8 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold">まずは触ってみる</h2>
          <p className="text-base text-muted-foreground">
            アカウント登録は数十秒で完了します。
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button size="lg" asChild>
            <Link href="/signup">無料で始める</Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <Link href="/features">機能を見る</Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
