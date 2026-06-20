import type { UsageMetric } from "./usageFormat";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * 利用状況サマリーの Presentational コンポーネント。
 * props のみで描画し副作用を持たないため Server Component。
 * メトリクスのグリッド表示だけを担い、取得・状態は Container 側が持つ。
 */
export function UsageCard({
  windowDays,
  metrics,
}: {
  windowDays: number
  metrics: UsageMetric[]
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>利用状況</CardTitle>
        <CardDescription>
          直近
          {" "}
          {windowDays}
          {" "}
          日間 (過去
          {" "}
          {windowDays}
          ×24 時間) の使用量
        </CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {metrics.map(metric => (
            <div
              key={metric.key}
              className="rounded-lg border bg-muted/30 p-4"
            >
              <dt className="text-sm text-muted-foreground">{metric.label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">
                {metric.value}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}
