"use client";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PlanComparison } from "@/features/billing/PlanComparison";
import { useAppSelector } from "@/store/hooks";

/**
 * 請求まわりの共通コンテンツ（プラン・支払い方法・案内文）。
 * 使用側でページとして表示するか、モーダル内に配置するかを決める。
 */
export function BillingContent() {
  const plan = useAppSelector(state => state.auth.profile?.plan ?? null);

  return (
    <div className="space-y-6">
      <Card className="border-0 bg-transparent shadow-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            現在のプラン
            {plan
              ? (
                  <Badge variant="secondary" className="px-3 py-1.5 text-base">
                    {plan}
                  </Badge>
                )
              : (
                  <span className="text-sm font-normal text-muted-foreground">未設定</span>
                )}
          </CardTitle>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>プラン比較</CardTitle>
          {/* FIXME: これは開発用のとりあえずのui。必ず修正すること。 */}
          <p>これは開発用のとりあえずのui。必ず修正すること。</p>

        </CardHeader>
        <CardContent>
          <PlanComparison />
        </CardContent>
      </Card>
    </div>
  );
}
