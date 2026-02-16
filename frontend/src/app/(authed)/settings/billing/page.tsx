import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata = {
  title: "請求",
  description: "プラン・支払い方法・請求履歴を管理します。",
};

export default function BillingPage() {
  return (
    <div className="flex w-full flex-col items-center">
      <div className="w-full space-y-6 px-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">請求</h1>
          <p className="mt-1 text-muted-foreground">
            プラン・支払い方法・請求履歴を管理します。
          </p>
        </div>

        <Card className="border-0 bg-transparent shadow-none">
          <CardHeader>
            <CardTitle>現在のプラン</CardTitle>
            <CardDescription>
              プランの変更や支払い方法の設定は今後利用可能になります。
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              請求情報はプロフィール画面でも確認できます。
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
