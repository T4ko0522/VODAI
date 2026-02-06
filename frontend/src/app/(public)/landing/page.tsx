import { Footer } from "@/components/Footer";
import { PublicHeader } from "@/components/PublicHeader";

export const revalidate = 3600;

export default function LandingPage() {
  return (
    <>
      <PublicHeader />
      <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-8 px-6 pt-28 pb-16">
        <section className="space-y-4">
          <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
            VODAI
          </p>
          <h1 className="text-4xl/tight font-semibold md:text-5xl">
            Remotion × LLM で編集作業を高速化する動画制作ワークスペース
          </h1>
          <p className="max-w-2xl text-base text-muted-foreground md:text-lg">
            ログイン後はタイムラインと制作フローに直行。公開ページでは機能概要と
            事例をまとめて確認できます。
          </p>
        </section>
        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-border/70 p-4">
            <h2 className="text-base font-semibold">テンプレート生成</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              プロンプトから即座にベース構成を生成し、編集に集中できます。
            </p>
          </div>
          <div className="rounded-xl border border-border/70 p-4">
            <h2 className="text-base font-semibold">チーム共有</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              進行中のタイムラインを共有し、レビューを最短化します。
            </p>
          </div>
          <div className="rounded-xl border border-border/70 p-4">
            <h2 className="text-base font-semibold">高速レンダリング</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              バックグラウンド処理で待ち時間を削減し、集中力を保てます。
            </p>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
