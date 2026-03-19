"use client";

import type * as React from "react";
import type { TextOverlayStyle } from "../../../types";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { PlusIcon } from "../../../shared/components/icons";
import { useWorkspaceStore } from "../../workspace/state/workspace-store";
import { GOOGLE_FONTS_URL } from "../constants/google-fonts";

export type TextPreset = {
  id: string
  label: string
  overlay: Partial<TextOverlayStyle>
};

/** Google Fonts の family 名と CSS 用の font-family 値 */
export type GoogleFontOption = {
  id: string
  label: string
  /** Google Fonts の family 名（URL 用） */
  family: string
  /** CSS に渡す値（例: "Noto Sans JP", sans-serif） */
  fontFamily: string
};

/** ファイル（ttf/otf/woff 等）からインポートしたフォント */
export type CustomFontOption = {
  id: string
  label: string
  /** CSS に渡す値（例: "My Font", sans-serif） */
  fontFamily: string
  /** @font-face で使う blob URL */
  objectUrl: string
};

/** 一覧で扱うフォント（Google または ファイル） */
export type FontOption = GoogleFontOption | CustomFontOption;

type PanelTextProps = {
  presets?: TextPreset[]
  /** Google Fonts の選択肢。未指定時は GOOGLE_FONTS を使用 */
  fontOptions?: GoogleFontOption[]
  /** ワークスペースから復元されたカスタムフォント */
  initialCustomFonts?: CustomFontOption[]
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

const DEFAULT_PRESETS: TextPreset[] = [
  {
    id: "title",
    label: "タイトル",
    overlay: {
      text: "タイトル",
      fontSize: 72,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      textAlign: "center",
      position: { x: 50, y: 50 },
      animation: "fade-in",
    },
  },
  {
    id: "caption",
    label: "キャプション",
    overlay: {
      text: "キャプション",
      fontSize: 36,
      fontFamily: "Inter, sans-serif",
      fontWeight: "normal",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 60,
      textAlign: "center",
      position: { x: 50, y: 85 },
      animation: "slide-up",
    },
  },
  {
    id: "subtitle",
    label: "字幕",
    overlay: {
      text: "字幕テキスト",
      fontSize: 28,
      fontFamily: "Inter, sans-serif",
      fontWeight: "normal",
      color: "#ffffff",
      backgroundColor: "#000000",
      backgroundOpacity: 70,
      textAlign: "center",
      position: { x: 50, y: 90 },
      animation: "fade-in",
    },
  },
  {
    id: "credit",
    label: "クレジット",
    overlay: {
      text: "Credit",
      fontSize: 24,
      fontFamily: "Georgia, serif",
      fontWeight: "normal",
      color: "#cccccc",
      textAlign: "center",
      position: { x: 50, y: 95 },
      animation: "fade-in",
    },
  },
  {
    id: "outlined",
    label: "白文字 + 黒フチ",
    overlay: {
      text: "テロップ",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      textAlign: "center",
      position: { x: 50, y: 80 },
      animation: "none",
      strokes: [{ color: "#000000", width: 4 }],
    },
  },
  {
    id: "outlined-shadow",
    label: "赤文字 + 白フチ + 黒シャドウ",
    overlay: {
      text: "テロップ",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ff3333",
      textAlign: "center",
      position: { x: 50, y: 80 },
      animation: "none",
      strokes: [{ color: "#ffffff", width: 4 }],
      dropShadows: [{ color: "#000000", offsetX: 3, offsetY: 3, blur: 2 }],
    },
  },
  {
    id: "multi-stroke",
    label: "多重フチ",
    overlay: {
      text: "テロップ",
      fontSize: 48,
      fontFamily: "Inter, sans-serif",
      fontWeight: "bold",
      color: "#ffffff",
      textAlign: "center",
      position: { x: 50, y: 80 },
      animation: "none",
      strokes: [
        { color: "#000000", width: 8 },
        { color: "#ff6600", width: 4 },
      ],
    },
  },
];

/** プレビュー用の固定文言 */
const PREVIEW_TEXT = "プレビューテキスト";

const FONT_FILE_ACCEPT = ".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2";

/** ファイル名から拡張子を除いたラベルを取得 */
function labelFromFileName(name: string): string {
  return name.replace(/\.(ttf|otf|woff2?)$/i, "").trim() || "Custom Font";
}

/** フォントファイルから CustomFontOption を生成 */
function customFontFromFile(file: File): CustomFontOption {
  const label = labelFromFileName(file.name);
  const objectUrl = URL.createObjectURL(file);
  const id = `file-${Date.now()}-${label.replace(/\s+/g, "-")}`;
  return {
    id,
    label,
    fontFamily: `"${label}", sans-serif`,
    objectUrl,
  };
}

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

/** フォント読み込み用 link を document に追加（Google Fonts 全フォント一括） */
function useGoogleFonts() {
  useEffect(() => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = GOOGLE_FONTS_URL;
    document.head.appendChild(link);
    return () => {
      document.head.removeChild(link);
    };
  }, []);
}

/** ファイルフォント用の @font-face を注入。object URL はアンマウント時のみ破棄 */
function useCustomFonts(customFonts: CustomFontOption[]) {
  const urlsRef = useRef<string[]>([]);

  useEffect(() => {
    urlsRef.current = customFonts.map(f => f.objectUrl);
    if (customFonts.length === 0)
      return;
    const style = document.createElement("style");
    style.setAttribute("data-panel-text-custom-fonts", "true");
    const rules = customFonts.map(
      f => `@font-face{font-family:"${f.label.replace(/"/g, "\\\"")}";src:url("${f.objectUrl}");}`,
    );
    style.textContent = rules.join("\n");
    document.head.appendChild(style);
    return () => {
      document.head.removeChild(style);
    };
  }, [customFonts]);

  useEffect(() => {
    return () => {
      urlsRef.current.forEach(u => URL.revokeObjectURL(u));
    };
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
    ? "border-neutral-700 bg-(--surface-2) ring-1 ring-neutral-700 ring-inset"
    : "border-transparent bg-transparent hover:border-(--border-default) hover:bg-(--surface-2)";
  const labelClass = isSelected ? "text-white" : "text-neutral-400 group-hover:text-neutral-200";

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
        className="shrink-0 rounded-sm bg-neutral-800 p-1.5 text-neutral-500 opacity-0 transition-all group-hover:opacity-100 hover:bg-(--accent-primary) hover:text-white"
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
      <span className="text-[11px] font-bold tracking-widest text-(--text-tertiary) uppercase">
        テキスト
      </span>
    </div>
  );
}

type FontImportSectionProps = {
  onImport: (option: CustomFontOption) => void
};

function FontImportSection({ onImport }: FontImportSectionProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const createBinaryFile = useWorkspaceStore(s => s.createBinaryFile);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file)
        return;
      const option = customFontFromFile(file);
      onImport(option);
      // ワークスペースの public/fonts/ にもバイナリファイルを配置
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        createBinaryFile(`public/fonts/${file.name}`, dataUrl, file.type || "font/ttf");
      };
      reader.onerror = () => {
        console.error(`フォントファイルの読み込みに失敗しました: ${file.name}`, reader.error);
      };
      reader.readAsDataURL(file);
      e.target.value = "";
    },
    [onImport, createBinaryFile],
  );

  const handleClick = useCallback(() => {
    inputRef.current?.click();
  }, []);

  return (
    <div className="flex gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={FONT_FILE_ACCEPT}
        onChange={handleChange}
        className="hidden"
        aria-label="フォントファイルを選択"
      />
      <Button
        type="button"
        variant="primaryAction"
        size="sm"
        className="h-8 flex-1 text-xs"
        onClick={handleClick}
      >
        フォントファイルを選択（TTF / OTF / WOFF）
      </Button>
    </div>
  );
}

export const PanelText = memo(({
  presets = DEFAULT_PRESETS,
  fontOptions = GOOGLE_FONTS,
  initialCustomFonts,
  selectedId,
  onSelect,
  onAddToTimeline,
}: PanelTextProps) => {
  const list = presets.length > 0 ? presets : DEFAULT_PRESETS;
  const [importedFonts, setImportedFonts] = useState<CustomFontOption[]>(initialCustomFonts ?? []);

  const combinedFonts = useMemo<FontOption[]>(
    () => [...importedFonts, ...fontOptions],
    [importedFonts, fontOptions],
  );

  useGoogleFonts();
  useCustomFonts(importedFonts);

  const selectedFont = combinedFonts.find(f => f.id === selectedId) ?? combinedFonts[0];
  const previewFontFamily = selectedFont?.fontFamily ?? combinedFonts[0]?.fontFamily ?? "sans-serif";

  const handleImportFont = useCallback(
    (option: CustomFontOption) => {
      setImportedFonts(prev => [...prev, option]);
      onSelect({
        id: option.id,
        label: option.label,
        overlay: { fontFamily: option.fontFamily },
      });
    },
    [onSelect],
  );

  const handleAddWithFont = useCallback(
    (fontOption: FontOption) => {
      const basePreset = list[0];
      if (!basePreset)
        return;
      onAddToTimeline({
        ...basePreset,
        overlay: { ...basePreset.overlay, fontFamily: fontOption.fontFamily },
      });
    },
    [list, onAddToTimeline],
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

  const handleAddPreset = useCallback(
    (preset: TextPreset) => {
      onAddToTimeline(preset);
    },
    [onAddToTimeline],
  );

  return (
    <div className="relative flex h-full flex-col">
      <PanelTextHeader />
      <TextPreviewSection fontFamily={previewFontFamily} />

      <div className="flex-1 overflow-y-auto p-2">
        <div className="mb-4">
          <p className="mb-2 text-[10px] font-bold tracking-wider text-(--text-tertiary) uppercase">
            プリセット
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {list.map(preset => (
              <button
                key={preset.id}
                type="button"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/vnd.vodai.text-preset", JSON.stringify(preset.overlay));
                  e.dataTransfer.effectAllowed = "copy";
                }}
                className="group flex cursor-grab items-center justify-between rounded-lg border border-transparent bg-(--surface-1) px-3 py-2.5 text-left transition-all hover:border-(--border-default) hover:bg-(--surface-2) active:cursor-grabbing"
                onClick={() => handleAddPreset(preset)}
              >
                <span
                  className="truncate text-[12px] text-(--text-secondary) group-hover:text-(--text-primary)"
                  style={{
                    fontFamily: preset.overlay.fontFamily ?? "Inter, sans-serif",
                    fontWeight: preset.overlay.fontWeight ?? "normal",
                    fontSize: Math.min(Number(preset.overlay.fontSize ?? 14), 16),
                  }}
                >
                  {preset.label}
                </span>
                <PlusIcon className="ml-1 size-3 shrink-0 text-(--text-muted) opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3">
          <p className="mb-2 text-[10px] font-bold tracking-wider text-(--text-tertiary) uppercase">
            フォントをインポート
          </p>
          <FontImportSection onImport={handleImportFont} />
          <p className="mt-1.5 text-[10px] text-(--text-muted)">
            TTF / OTF / WOFF / WOFF2 を選択して追加
          </p>
        </div>

        {importedFonts.length > 0 && (
          <div className="mb-4">
            <p className="mb-2 text-[10px] font-bold tracking-wider text-(--text-tertiary) uppercase">
              インポートしたフォント
            </p>
            <div className="space-y-1">
              {importedFonts.map(font => (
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
        )}

        <p className="mb-2 text-[10px] font-bold tracking-wider text-(--text-tertiary) uppercase">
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
