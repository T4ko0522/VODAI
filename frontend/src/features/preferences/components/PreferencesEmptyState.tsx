import { Brain } from "lucide-react";

export function PreferencesEmptyState() {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
      <Brain className="size-12 text-muted-foreground" />
      <div className="space-y-2">
        <p className="text-base font-medium">まだ嗜好が学習されていません</p>
        <p className="text-sm text-muted-foreground">
          チャットで動画編集の指示を行うと、AIがあなたの好みを学習します。
          <br />
          学習した嗜好はここで確認・編集できます。
        </p>
      </div>
    </div>
  );
}
