"use client";

import type { Preference } from "@v1/preferences/schema";
import { useMemo } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { getCategoryFromKey, PREFERENCE_CATEGORIES } from "@/features/preferences/types";
import { PreferenceRow } from "./PreferenceRow";

const CATEGORY_LABELS: Record<string, string> = {
  subtitle: "テロップ",
  color: "配色",
  tempo: "テンポ",
  audio: "音声",
  layout: "レイアウト",
  general: "全般",
};

type Props = {
  items: Preference[]
  pendingIds: Set<string>
  selectedIds: Set<string>
  onWeightChange: (id: string, weight: number) => void
  onToggleSelect: (id: string) => void
  onRequestDelete: (id: string) => void
};

export function PreferencesList({
  items,
  pendingIds,
  selectedIds,
  onWeightChange,
  onToggleSelect,
  onRequestDelete,
}: Props) {
  const grouped = useMemo(() => {
    const map = new Map<string, Preference[]>();
    for (const item of items) {
      const category = getCategoryFromKey(item.key);
      const existing = map.get(category) ?? [];
      map.set(category, [...existing, item]);
    }
    return map;
  }, [items]);

  const nonEmptyCategories = PREFERENCE_CATEGORIES.filter(cat => (grouped.get(cat)?.length ?? 0) > 0);
  const defaultValues = nonEmptyCategories.map(cat => `category-${cat}`);

  if (nonEmptyCategories.length === 0) {
    return null;
  }

  return (
    <Accordion type="multiple" defaultValue={defaultValues} className="w-full">
      {nonEmptyCategories.map((category) => {
        const categoryItems = grouped.get(category) ?? [];
        return (
          <AccordionItem key={category} value={`category-${category}`}>
            <AccordionTrigger className="text-base font-semibold">
              {CATEGORY_LABELS[category] ?? category}
              <span className="ml-2 text-sm font-normal text-muted-foreground">
                (
                {categoryItems.length}
                )
              </span>
            </AccordionTrigger>
            <AccordionContent>
              <div className="divide-y">
                {categoryItems.map(item => (
                  <PreferenceRow
                    key={item.id}
                    item={item}
                    isPending={pendingIds.has(item.id)}
                    isChecked={selectedIds.has(item.id)}
                    onWeightChange={(weight) => { onWeightChange(item.id, weight); }}
                    onToggleSelect={(next) => {
                      if (next !== selectedIds.has(item.id)) {
                        onToggleSelect(item.id);
                      }
                    }}
                    onRequestDelete={() => { onRequestDelete(item.id); }}
                  />
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}
