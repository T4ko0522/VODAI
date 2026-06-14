"use client";

import type { Preference } from "@v1/preferences/schema";
import { Bot, Loader2, MessageSquare, Settings, Trash2, Zap } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { getWeightTier } from "@/features/preferences/types";
import { PreferenceCheckbox } from "./PreferenceCheckbox";

type Props = {
  item: Preference
  isPending: boolean
  isChecked: boolean
  onWeightChange: (weight: number) => void
  onToggleSelect: (next: boolean) => void
  onRequestDelete: () => void
};

const SOURCE_ICONS: Record<Preference["source"], React.ReactNode> = {
  chat: <MessageSquare className="size-4 text-muted-foreground" aria-label="チャット由来" />,
  accept_reject: <Zap className="size-4 text-muted-foreground" aria-label="採用/却下由来" />,
  manual: <Settings className="size-4 text-muted-foreground" aria-label="手動設定" />,
  system: <Bot className="size-4 text-muted-foreground" aria-label="システム設定" />,
};

const WEIGHT_TIER_LABELS = {
  high: "高",
  medium: "中",
  low: "低",
} as const;

export function PreferenceRow({
  item,
  isPending,
  isChecked,
  onWeightChange,
  onToggleSelect,
  onRequestDelete,
}: Props) {
  const [draftWeight, setDraftWeight] = useState<number | null>(null);
  // 手動設定レンジは 0.1〜10.0 だが、accept 加算で weight は 10 超になりうる。
  // 表示は実値のまま、クランプはスライダー位置のみに留める (保存値を 10.0 と偽らない)
  const displayWeight = draftWeight ?? item.weight;
  const sliderWeight = Math.min(displayWeight, 10.0);
  const tier = getWeightTier(item.effective_weight);

  return (
    <div className="flex items-start gap-4 py-4">
      <div className="mt-1 shrink-0">
        <PreferenceCheckbox
          isChecked={isChecked}
          onCheckedChange={onToggleSelect}
          ariaLabel={`${item.title} を選択`}
        />
      </div>

      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-base font-medium">{item.title}</span>
          {SOURCE_ICONS[item.source]}
          {item.tags.map(tag => (
            <Badge key={tag} variant="secondary" className="text-sm">
              {tag}
            </Badge>
          ))}
        </div>

        <div className="flex items-center gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                重み:
                {displayWeight.toFixed(1)}
              </span>
              <span className="text-sm text-muted-foreground">
                有効値:
                {" "}
                {item.effective_weight.toFixed(2)}
                {" "}
                (
                {WEIGHT_TIER_LABELS[tier]}
                )
              </span>
            </div>
            <Slider
              min={0.1}
              max={10.0}
              step={0.1}
              value={[sliderWeight]}
              onValueChange={([value]) => {
                if (value !== undefined) {
                  setDraftWeight(value);
                }
              }}
              onValueCommit={([value]) => {
                if (value !== undefined) {
                  setDraftWeight(null);
                  onWeightChange(value);
                }
              }}
              disabled={isPending}
              aria-label={`${item.title} の重み`}
              className="w-full"
            />
          </div>
        </div>
      </div>

      <div className="mt-1 shrink-0">
        {isPending
          ? (
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            )
          : (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={onRequestDelete}
                aria-label={`${item.title} を忘れる`}
                className="size-9 text-destructive hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </Button>
            )}
      </div>
    </div>
  );
}
