"use client";

import { Checkbox } from "@/components/ui/checkbox";

type Props = {
  isChecked: boolean
  onCheckedChange: (next: boolean) => void
  ariaLabel: string
};

export function PreferenceCheckbox({ isChecked, onCheckedChange, ariaLabel }: Props) {
  return (
    <Checkbox
      checked={isChecked}
      onCheckedChange={(value) => {
        onCheckedChange(value === true);
      }}
      aria-label={ariaLabel}
    />
  );
}
