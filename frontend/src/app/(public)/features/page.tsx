import type { LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import {
  AudioLines,
  Cloud,
  LayoutTemplate,
  MessageSquare,
  Play,
  Scissors,
  Smile,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "機能 | VODAI",
  description:
    "VODAI が提供する機能の一覧。LLM 対話編集、自動文字起こし、感情検出、シーン検出、編集嗜好の学習、サーバー側レンダリングなど。",
};

type Feature = {
  icon: LucideIcon
  title: string
  description: string
};

const features: Feature[] = [
  {
    icon: MessageSquare,
    title: "LLM 対話による編集指示",
    description:
      "「もう少しテンポよく」「ここはカット」など自然言語で指示を送るだけで、AI が編集方針を策定します。",
  },
  {
    icon: Play,
    title: "Remotion プレビュー",
    description:
      "タイムラインは React コードで表現され、ブラウザ内で即時にプレビュー。会話と確認の往復がストレスなく回ります。",
  },
  {
    icon: AudioLines,
    title: "自動文字起こし + 話者分離",
    description:
      "Voxtral によりアップロード後すぐに発話のテキスト化と話者ごとの区間分割が完了します。",
  },
  {
    icon: Smile,
    title: "感情検出",
    description:
      "wav2vec2 ベースの日本語ファインチューニングモデルで、発話の感情強度を推定します。",
  },
  {
    icon: Scissors,
    title: "シーン検出による自動カット点",
    description:
      "scenedetect が映像の切れ目を抽出し、編集の起点となるカット候補を自動生成します。",
  },
  {
    icon: LayoutTemplate,
    title: "React プリセット適用",
    description:
      "テンプレートと演出レイヤーを UI から適用。コードに触れずに表現の幅を広げられます。",
  },
  {
    icon: Sparkles,
    title: "編集嗜好の学習",
    description:
      "対話の指示・採用 / 却下・微調整パターンを蓄積し、提案精度を継続的に向上させます。",
  },
  {
    icon: Cloud,
    title: "安定したサーバー側エクスポート",
    description:
      "最終レンダリングはサーバー側 Remotion で実行。長時間の出力でもブラウザを閉じて待てます。",
  },
];

export default function FeaturesPage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col gap-16 px-6 pt-28 pb-20">
      <section className="space-y-6">
        <p className="text-sm font-semibold tracking-[0.3em] text-muted-foreground uppercase">
          Features
        </p>
        <h1 className="text-4xl/tight font-semibold md:text-5xl/tight">
          編集を加速する 8 つの機能
        </h1>
        <p className="max-w-2xl text-lg text-muted-foreground">
          対話編集、ML による自動解析、嗜好学習、安定したエクスポート。
          動画制作のフロー全体をひとつのワークスペースに収めています。
        </p>
      </section>

      <section className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {features.map(({ icon: Icon, title, description }) => (
          <article
            key={title}
            className="flex flex-col gap-4 rounded-xl border border-border/70 p-6"
          >
            <span className="inline-flex size-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-6" aria-hidden />
            </span>
            <h2 className="text-lg font-semibold">{title}</h2>
            <p className="text-base text-muted-foreground">{description}</p>
          </article>
        ))}
      </section>

      <section className="flex flex-col items-start gap-4 rounded-2xl border border-border/70 p-8 md:flex-row md:items-center md:justify-between">
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold">使い始める準備はできています</h2>
          <p className="text-base text-muted-foreground">
            ブラウザだけで完結。インストール不要です。
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button size="lg" asChild>
            <Link href="/signup">無料で始める</Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <Link href="/pricing">料金を見る</Link>
          </Button>
        </div>
      </section>
    </main>
  );
}
