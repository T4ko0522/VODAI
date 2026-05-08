import { ThemeSelector } from "./ThemeSelector";

export default function AppearancePage() {
  return (
    <div className="flex w-full flex-col items-center">
      <div className="w-full space-y-8 px-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">外観</h1>
          <p className="mt-2 text-base text-muted-foreground">
            テーマや表示の外観を設定します。
          </p>
        </div>

        <ThemeSelector />
      </div>
    </div>
  );
}
