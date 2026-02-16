import { Check, X } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

const cellClass = "px-4 py-4 text-base";

/** セル値: テキストのみ / チェックのみ / テキストとチェックの併用 */
type PlanCellValue = string | boolean | { text: string, check: boolean };

function PlanCell({
  value,
  isPro,
}: { value: PlanCellValue, isPro: boolean }) {
  if (typeof value === "boolean") {
    const included = value;
    return (
      <TableCell
        className={cn(
          cellClass,
          "text-center",
          isPro && included && "bg-primary/5 font-medium",
        )}
      >
        {included
          ? (
              <Check className="mx-auto size-7 text-success" aria-hidden />
            )
          : (
              <X className="mx-auto size-7 text-muted-foreground" aria-hidden />
            )}
      </TableCell>
    );
  }

  if (typeof value === "object" && value !== null && "text" in value && "check" in value) {
    const { text, check } = value;
    const Icon = check ? Check : X;
    return (
      <TableCell
        className={cn(
          cellClass,
          "text-center",
          isPro && check && "bg-primary/5 font-medium",
        )}
      >
        <span className="flex flex-wrap items-center justify-center gap-2">
          <span
            className={cn(
              !check && "text-muted-foreground",
              isPro && check && "font-medium text-foreground",
            )}
          >
            {text}
          </span>
          <Icon
            className={cn(
              "size-6 shrink-0",
              check ? "text-success" : "text-muted-foreground",
            )}
            aria-hidden
          />
        </span>
      </TableCell>
    );
  }

  return (
    <TableCell
      className={cn(
        cellClass,
        "text-center text-muted-foreground",
        isPro && "bg-primary/5 font-medium text-foreground",
      )}
    >
      {value}
    </TableCell>
  );
}

/**
 * 無料プランとProプランの機能比較表。
 */
export function PlanComparison() {
  const rows: { feature: string, free: PlanCellValue, pro: PlanCellValue }[] = [
    { feature: "簡単な動画編集", free: true, pro: true },
    { feature: "動画の長さ", free: "5分まで", pro: "60分まで" },
    { feature: "書き出し解像度", free: "720p", pro: "4K" },
    { feature: "AIテキスト要約", free: false, pro: true },
    { feature: "AI音声認識（文字起こし）", free: false, pro: true },
    { feature: "優先レンダリング", free: false, pro: true },
    { feature: "サポート", free: "コミュニティ", pro: "メールサポート" },
  ];

  return (
    <Table className="text-base">
      <TableHeader>
        <TableRow>
          <TableHead className="h-14 w-[50%] px-4 py-3 text-base">機能</TableHead>
          <TableHead className="h-14 w-[25%] px-4 py-3 text-center text-base">無料</TableHead>
          <TableHead className="h-14 w-[25%] px-4 py-3 text-center text-base">Pro</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(row => (
          <TableRow key={row.feature}>
            <TableCell className={cn(cellClass, "font-medium")}>
              {row.feature}
            </TableCell>
            <PlanCell value={row.free} isPro={false} />
            <PlanCell value={row.pro} isPro />
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
