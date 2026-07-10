"use client";

import type * as React from "react";
import { memo, useId, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon, PanelLeftClose } from "../../../shared/components/icons";

/**
 * Shared Panel Header Component.
 * Used at the top of all side panels for consistent styling
 */
export const PanelHeader = memo(({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children?: React.ReactNode
}) => {
  return (
    <div className="flex h-14 shrink-0 items-center justify-between border-b border-(--border-default) px-4">
      <h2 className="text-xs font-bold tracking-widest text-(--text-tertiary) uppercase">{title}</h2>
      <div className="flex items-center gap-2">
        {children}
        <button
          type="button"
          aria-label="パネルを閉じる"
          className="cursor-pointer rounded-sm p-1.5 text-(--text-secondary) transition-colors hover:bg-(--hover-overlay)"
          onClick={onClose}
        >
          <PanelLeftClose className="size-4" />
        </button>
      </div>
    </div>
  );
});

PanelHeader.displayName = "PanelHeader";

/**
 * Collapsible Panel Section with border (for Settings-style panels)
 */
export const PanelSectionBordered = memo(({
  title,
  icon,
  children,
  defaultOpen = true,
}: {
  title: string
  icon?: React.ReactNode
  children: React.ReactNode
  defaultOpen?: boolean
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className="rounded-lg border border-(--border-default)">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-label={`${title}セクションを${isOpen ? "閉じる" : "開く"}`}
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center gap-2 rounded-t-lg bg-(--hover-overlay) p-3 transition-colors hover:bg-(--active-overlay)"
      >
        {isOpen
          ? (
              <ChevronDownIcon className="size-4 text-(--text-secondary)" />
            )
          : (
              <ChevronRightIcon className="size-4 text-(--text-secondary)" />
            )}
        {icon}
        <span className="text-xs font-semibold tracking-wide text-(--text-primary) uppercase">{title}</span>
      </button>
      {isOpen && <div className="space-y-4 rounded-b-lg border-t border-(--border-default) p-4">{children}</div>}
    </div>
  );
});

PanelSectionBordered.displayName = "PanelSectionBordered";

/**
 * Simple Collapsible Panel Section (for Inspector-style panels)
 */
export const PanelSection = memo(({
  title,
  defaultOpen = true,
  children,
  badge,
}: {
  title: string
  defaultOpen?: boolean
  children: React.ReactNode
  badge?: React.ReactNode
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-label={`${title}セクションを${isOpen ? "閉じる" : "開く"}`}
        onClick={() => setIsOpen(!isOpen)}
        className="group flex items-center justify-between py-1.5"
      >
        <div className="flex items-center gap-2">
          <span className="inline-block h-3 w-0.5 rounded-full bg-(--accent-primary)/60" aria-hidden />
          <span className="text-[11px] font-bold tracking-wide text-(--text-secondary) uppercase transition-colors group-hover:text-(--text-tertiary)">
            {title}
          </span>
          {badge}
        </div>
        <svg
          className={`size-3 text-(--text-muted) transition-transform ${isOpen ? "rotate-0" : "-rotate-90"}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {isOpen && <div className="flex flex-col gap-2.5 pt-2 pb-1">{children}</div>}
    </div>
  );
});

PanelSection.displayName = "PanelSection";

/**
 * Panel Divider - horizontal line between sections
 */
export const PanelDivider = memo(() => {
  return <div className="h-px bg-(--border-default)" />;
});

PanelDivider.displayName = "PanelDivider";

/**
 * Panel Container - wrapper for panel content
 */
export const PanelContainer = memo(({
  children,
  className = "",
}: {
  children: React.ReactNode
  className?: string
}) => {
  return (
    <div
      className={`flex size-full flex-col border-r border-(--border-default) bg-(--surface-0) ${className}`}
    >
      {children}
    </div>
  );
});

PanelContainer.displayName = "PanelContainer";

/**
 * Panel Content - scrollable content area
 */
export const PanelContent = memo(({
  children,
  className = "",
}: {
  children: React.ReactNode
  className?: string
}) => {
  return (
    <div className={`flex flex-1 flex-col gap-2.5 overflow-y-auto p-3 ${className}`}>{children}</div>
  );
});

PanelContent.displayName = "PanelContent";

/**
 * Shared Toggle Component
 */
export const Toggle = memo(({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description?: string
  checked: boolean
  onChange: (checked: boolean) => void
}) => {
  return (
    <label className="group flex cursor-pointer items-start gap-3">
      <div className="relative mt-0.5">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} className="sr-only" />
        <div
          className={`h-5 w-9 rounded-full transition-colors ${checked ? "bg-(--accent-primary)" : "bg-(--surface-3)"}`}
        />
        <div
          className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </div>
      <div className="flex-1">
        <div className="text-sm text-(--text-primary) transition-colors group-hover:text-white">
          {label}
        </div>
        {description && <div className="mt-0.5 text-xs text-(--text-secondary)">{description}</div>}
      </div>
    </label>
  );
});

Toggle.displayName = "Toggle";

/**
 * Shared Select Component
 */
export const Select = memo(({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string | number
  options: { value: string | number, label: string }[]
  onChange: (value: string) => void
}) => {
  const selectId = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={selectId} className="text-xs text-(--text-tertiary)">{label}</label>
      <select
        id={selectId}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="w-full cursor-pointer appearance-none rounded-lg border border-(--border-default) bg-(--surface-0) px-3 py-2 text-sm text-(--text-primary) focus:border-(--accent-primary) focus:outline-none"
      >
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
});

Select.displayName = "Select";

/**
 * Shared Number Input Component
 */
export const NumberInput = memo(({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  onChange: (value: number) => void
}) => {
  const inputId = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="text-xs text-(--text-tertiary)">{label}</label>
      <div className="flex items-center gap-2">
        <input
          id={inputId}
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={e => onChange(Number(e.target.value))}
          className="flex-1 rounded-lg border border-(--border-default) bg-(--surface-0) px-3 py-2 text-sm text-(--text-primary) focus:border-(--accent-primary) focus:outline-none"
        />
        {unit && <span className="text-xs text-(--text-secondary)">{unit}</span>}
      </div>
    </div>
  );
});

NumberInput.displayName = "NumberInput";

/**
 * Shared Action Button Component
 */
export const ActionButton = memo(({
  icon,
  label,
  onClick,
  disabled = false,
  variant = "default",
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
  variant?: "default" | "danger"
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`flex flex-col items-center justify-center gap-1 rounded-md border p-2 transition-all ${
        disabled
          ? "cursor-not-allowed border-(--border-default) bg-(--hover-overlay) opacity-40"
          : variant === "danger"
            ? "border-(--border-default) text-(--text-tertiary) hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400"
            : "border-(--border-default) text-(--text-tertiary) hover:border-(--border-emphasis) hover:bg-(--hover-overlay) hover:text-white"
      }`}
    >
      {icon}
      <span className="text-[11px] font-medium">{label}</span>
    </button>
  );
});

ActionButton.displayName = "ActionButton";

/**
 * Info Card - for displaying metadata or info blocks
 */
export const InfoCard = memo(({
  children,
  className = "",
}: {
  children: React.ReactNode
  className?: string
}) => {
  return (
    <div className={`rounded-lg border border-(--border-default) bg-(--surface-3) p-3 ${className}`}>
      {children}
    </div>
  );
});

InfoCard.displayName = "InfoCard";

/**
 * Info Row - for key-value pairs in info cards
 */
export const InfoRow = memo(({
  label,
  value,
}: {
  label: string
  value: React.ReactNode
}) => {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-(--text-secondary)">{label}</span>
      <span className="font-mono text-(--text-primary)">{value}</span>
    </div>
  );
});

InfoRow.displayName = "InfoRow";
