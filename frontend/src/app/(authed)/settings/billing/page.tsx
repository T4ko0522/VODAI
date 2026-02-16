import { BillingContent } from "@/features/billing/BillingContent";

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

        <BillingContent />
      </div>
    </div>
  );
}
