import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata = {
  title: "ストレージ",
  description: "保存容量の使用状況を確認します。",
};

export default function StoragePage() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">ストレージ</h1>
        <p className="mt-1 text-muted-foreground">
          保存容量の使用状況を確認します。
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>使用量</CardTitle>
          <CardDescription>
            プロジェクトやメディアのストレージ使用量は今後ここで表示されます。
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            プランに応じて利用可能な容量が異なります。
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
