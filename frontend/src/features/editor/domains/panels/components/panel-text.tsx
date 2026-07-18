"use client";

import type * as React from "react";
import type { TextPreset } from "./panel-presets";
import { memo, useCallback, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PlusIcon } from "../../../shared/components/icons";

import { GOOGLE_FONTS_URL } from "../constants/google-fonts";

export type { TextPreset } from "./panel-presets";

/** Google Fonts の family 名と CSS 用の font-family 値 */
export type GoogleFontOption = {
  id: string
  label: string
  /** Google Fonts の family 名（URL 用） */
  family: string
  /** CSS に渡す値（例: "Noto Sans JP", sans-serif） */
  fontFamily: string
};

export type FontOption = GoogleFontOption;

type PanelTextProps = {
  /** Google Fonts の選択肢。未指定時は GOOGLE_FONTS を使用 */
  fontOptions?: GoogleFontOption[]
  selectedId: string | null
  onSelect: (preset: TextPreset) => void
  onAddToTimeline: (preset: TextPreset) => void
};

/** 様々な Google Fonts（日本語対応含む） */
const GOOGLE_FONTS: GoogleFontOption[] = [
  { id: "noto-sans-jp", label: "Noto Sans JP", family: "Noto+Sans+JP", fontFamily: "\"Noto Sans JP\", sans-serif" },
  { id: "noto-serif-jp", label: "Noto Serif JP", family: "Noto+Serif+JP", fontFamily: "\"Noto Serif JP\", serif" },
  { id: "m-plus-1p", label: "M PLUS 1p", family: "M+PLUS+1p", fontFamily: "\"M PLUS 1p\", sans-serif" },
  { id: "shippori-mincho", label: "Shippori Mincho", family: "Shippori+Mincho", fontFamily: "\"Shippori Mincho\", serif" },
  { id: "kosugi-maru", label: "Kosugi Maru", family: "Kosugi+Maru", fontFamily: "\"Kosugi Maru\", sans-serif" },
  { id: "mochiy-pop-one", label: "Mochiy Pop One", family: "Mochiy+Pop+One", fontFamily: "\"Mochiy Pop One\", sans-serif" },
  { id: "rocknroll-one", label: "RocknRoll One", family: "RocknRoll+One", fontFamily: "\"RocknRoll One\", sans-serif" },
  { id: "dotgothic16", label: "DotGothic16", family: "DotGothic16", fontFamily: "\"DotGothic16\", sans-serif" },
  { id: "rampart-one", label: "Rampart One", family: "Rampart+One", fontFamily: "\"Rampart One\", sans-serif" },
  { id: "yusei-magic", label: "Yusei Magic", family: "Yusei+Magic", fontFamily: "\"Yusei Magic\", sans-serif" },
  { id: "reggae-one", label: "Reggae One", family: "Reggae+One", fontFamily: "\"Reggae One\", sans-serif" },
  { id: "stick", label: "Stick", family: "Stick", fontFamily: "\"Stick\", sans-serif" },
  { id: "hachi-maru-pop", label: "Hachi Maru Pop", family: "Hachi+Maru+Pop", fontFamily: "\"Hachi Maru Pop\", handwriting" },
  { id: "kaisei-decol", label: "Kaisei Decol", family: "Kaisei+Decol", fontFamily: "\"Kaisei Decol\", serif" },
  { id: "potta-one", label: "Potta One", family: "Potta+One", fontFamily: "\"Potta One\", sans-serif" },
  { id: "dela-gothic-one", label: "Dela Gothic One", family: "Dela+Gothic+One", fontFamily: "\"Dela Gothic One\", sans-serif" },
  { id: "wdxl-lubrifont-jp-n", label: "WDXL Lubrifont JP N", family: "WDXL+Lubrifont+JP+N", fontFamily: "\"WDXL Lubrifont JP N\", sans-serif" },
];

/** プレビュー用の固定文言 */
const PREVIEW_TEXT = "プレビューテキスト";

/** パネル上部のプレビューエリア（選択フォントでプレビュー文言を表示） */
function TextPreviewSection({ fontFamily }: { fontFamily: string }) {
  return (
    <div className="shrink-0 border-b border-(--border-default) bg-(--surface-1) p-4">
      <p
        className="text-center text-lg font-medium text-(--text-primary)"
        style={{ fontFamily }}
      >
        {PREVIEW_TEXT}
      </p>
    </div>
  );
}

/**
 * フォント読み込み用 link を document に追加（Google Fonts 全フォント一括）。
 *
 * 参照カウントは持たない。一度追加した link は以降そのままにしておくことで、
 * HMR / React Strict Mode の二重 mount/unmount で link が消失する経路を排除する。
 * Google Fonts は CDN で強くキャッシュされるため、永続化のコストは無視できる。
 */
const GOOGLE_FONTS_LINK_ID = "vodai-google-fonts-link";
function useGoogleFonts() {
  useEffect(() => {
    if (document.getElementById(GOOGLE_FONTS_LINK_ID))
      return;
    const link = document.createElement("link");
    link.id = GOOGLE_FONTS_LINK_ID;
    link.rel = "stylesheet";
    link.href = GOOGLE_FONTS_URL;
    document.head.appendChild(link);
  }, []);
}

type FontItemProps = {
  fontOption: FontOption
  isSelected: boolean
  onSelect: (font: FontOption) => void
  onAddToTimeline: (font: FontOption) => void
};

const FontItem = memo(({ fontOption, isSelected, onSelect, onAddToTimeline }: FontItemProps) => {
  const handleAdd = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onAddToTimeline(fontOption);
    },
    [fontOption, onAddToTimeline],
  );

  const handleSelect = useCallback(() => {
    onSelect(fontOption);
  }, [fontOption, onSelect]);

  const cardClass = isSelected
    ? "border-(--border-default) bg-(--surface-2) ring-1 ring-(--border-default) ring-inset"
    : "border-transparent bg-transparent hover:border-(--border-default) hover:bg-(--surface-2)";
  const labelClass = isSelected ? "text-white" : "text-(--text-muted) group-hover:text-(--text-secondary)";

  const handleDragStart = useCallback(
    (e: React.DragEvent) => {
      e.dataTransfer.setData("application/vnd.vodai.text-font", JSON.stringify({ fontFamily: fontOption.fontFamily }));
      e.dataTransfer.effectAllowed = "copy";
    },
    [fontOption.fontFamily],
  );

  return (
    <div
      className={`group relative flex cursor-grab items-center gap-3 rounded-lg border p-2 transition-all select-none active:cursor-grabbing ${cardClass}`}
      onClick={handleSelect}
      draggable
      onDragStart={handleDragStart}
    >
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
        <p
          className={`truncate text-[12px] leading-tight ${labelClass}`}
          style={{ fontFamily: fontOption.fontFamily }}
        >
          {fontOption.label}
        </p>
      </div>
      <button
        type="button"
        className="shrink-0 rounded-sm bg-(--surface-2) p-1.5 text-(--text-faint) opacity-0 transition-all group-hover:opacity-100 hover:bg-(--accent-primary) hover:text-white"
        aria-label="タイムラインに追加"
        title="タイムラインに追加"
        onClick={handleAdd}
      >
        <PlusIcon className="size-2.5" />
      </button>
    </div>
  );
});
FontItem.displayName = "FontItem";

function PanelTextHeader() {
  return (
    <div className="flex shrink-0 items-center justify-center border-b border-(--border-default) p-3">
      <span className="text-xs font-bold tracking-widest text-(--text-tertiary) uppercase">
        フォント
      </span>
    </div>
  );
}

function FontImportSection() {
  return (
    <div className="flex gap-2">
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="flex flex-1">
              <Button
                type="button"
                variant="primaryAction"
                size="sm"
                className="h-8 flex-1 text-xs"
                disabled
              >
                フォントファイルを選択（TTF / OTF / WOFF）
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent>
            サポート予定
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}

export const PanelText = memo(({
  fontOptions = GOOGLE_FONTS,
  selectedId,
  onSelect,
  onAddToTimeline,
}: PanelTextProps) => {
  const combinedFonts = useMemo<FontOption[]>(
    () => fontOptions,
    [fontOptions],
  );

  useGoogleFonts();

  const selectedFont = combinedFonts.find(f => f.id === selectedId) ?? combinedFonts[0];
  const previewFontFamily = selectedFont?.fontFamily ?? combinedFonts[0]?.fontFamily ?? "sans-serif";

  const handleAddWithFont = useCallback(
    (fontOption: FontOption) => {
      onAddToTimeline({
        id: fontOption.id,
        label: fontOption.label,
        overlay: { fontFamily: fontOption.fontFamily },
      });
    },
    [onAddToTimeline],
  );

  const handleSelectFont = useCallback(
    (fontOption: FontOption) => {
      onSelect({
        id: fontOption.id,
        label: fontOption.label,
        overlay: { fontFamily: fontOption.fontFamily },
      });
    },
    [onSelect],
  );

  return (
    <div className="relative flex h-full flex-col">
      <PanelTextHeader />
      <TextPreviewSection fontFamily={previewFontFamily} />

      <div className="flex-1 overflow-y-auto p-2">
        <div className="mb-3">
          <p className="mb-2 text-xs font-bold tracking-wider text-(--text-tertiary) uppercase">
            フォントをインポート
          </p>
          <FontImportSection />
          <p className="mt-1.5 text-xs text-(--text-muted)">
            TTF / OTF / WOFF / WOFF2 を選択して追加
          </p>
        </div>

        <p className="mb-2 text-xs font-bold tracking-wider text-(--text-tertiary) uppercase">
          Google Fonts
        </p>
        <div className="space-y-1">
          {fontOptions.map(font => (
            <FontItem
              key={font.id}
              fontOption={font}
              isSelected={selectedId === font.id}
              onSelect={handleSelectFont}
              onAddToTimeline={handleAddWithFont}
            />
          ))}
        </div>
      </div>
    </div>
  );
});
PanelText.displayName = "PanelText";
