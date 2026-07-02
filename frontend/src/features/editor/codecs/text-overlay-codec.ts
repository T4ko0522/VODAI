import type { TextOverlayStyle } from "../schemas";

import { z } from "zod";
import { BACKGROUND_PADDING_LIMITS, FONT_SIZE_LIMITS } from "../constants";
import { animationConfigSchema, DEFAULT_ANIMATION, textDropShadowSchema, textOverlayPositionSchema, textStrokeSchema } from "../schemas";

// ---------------------------------------------------------------------------
// Decode: workspace clipProps (unknown) → TextOverlayStyle | null
// ---------------------------------------------------------------------------

/**
 * Workspace 復元用の lenient スキーマ。
 * LLM が clipProps を編集した結果、一部フィールドが欠損する可能性があるため
 * .default() / .catch() で安全にフォールバックする。
 */
const textOverlayDecodeSchema = z.object({
  text: z.string(),
  fontSize: z.number().catch(48).transform(value => Math.min(value, FONT_SIZE_LIMITS.MAX)),
  fontFamily: z.string().catch("Inter, sans-serif"),
  fontWeight: z.union([z.enum(["normal", "bold", "bolder", "lighter"]), z.number()]).catch("bold" as const),
  color: z.string().catch("#ffffff"),
  backgroundColor: z.string().catch("#000000"),
  backgroundOpacity: z.number().catch(0),
  backgroundPaddingX: z.number().min(BACKGROUND_PADDING_LIMITS.MIN).max(BACKGROUND_PADDING_LIMITS.MAX).optional().catch(undefined),
  backgroundPaddingY: z.number().min(BACKGROUND_PADDING_LIMITS.MIN).max(BACKGROUND_PADDING_LIMITS.MAX).optional().catch(undefined),
  textAlign: z.enum(["left", "center", "right"]).catch("center" as const),
  position: textOverlayPositionSchema.catch({ x: 50, y: 50 }),
  rotation: z.number().optional().catch(undefined),
  textShadow: z.string().optional().catch(undefined),
  strokes: z.array(textStrokeSchema).catch([]),
  dropShadows: z.array(textDropShadowSchema).catch([]),
  animation: z.union([
    // 新形式: オブジェクト
    animationConfigSchema.partial().transform(v => ({ ...DEFAULT_ANIMATION, ...v })),
    // 旧形式: 文字列 → 新形式に変換
    z.enum(["none", "fade-in", "fade-out", "slide-up", "slide-down", "typewriter"]).transform((val): z.infer<typeof animationConfigSchema> => {
      if (val === "fade-out")
        return { ...DEFAULT_ANIMATION, exit: "fade-out" };
      if (val === "none")
        return DEFAULT_ANIMATION;
      return { ...DEFAULT_ANIMATION, enter: val as "fade-in" | "slide-up" | "slide-down" | "typewriter" };
    }),
  ]).catch(DEFAULT_ANIMATION),
});

/**
 * unknown な clipProps から TextOverlayStyle を安全に復元する。
 * `text` フィールドが存在しない場合はテキストクリップではないと判定し null を返す。
 */
export function decodeTextOverlay(raw: Record<string, unknown>): TextOverlayStyle | null {
  if (typeof raw.text !== "string")
    return null;

  const result = textOverlayDecodeSchema.safeParse(raw);
  if (!result.success)
    return null;

  return result.data;
}

// ---------------------------------------------------------------------------
// Encode: TextOverlayStyle → clipProps (plain object for JSON serialization)
// ---------------------------------------------------------------------------

export type TextOverlayClipProps = {
  text: string
  fontSize: number
  fontFamily: string
  fontWeight: TextOverlayStyle["fontWeight"]
  color: string
  backgroundColor: string
  backgroundOpacity: number
  backgroundPaddingX?: number
  backgroundPaddingY?: number
  textAlign: TextOverlayStyle["textAlign"]
  position: { x: number, y: number }
  rotation: number
  textShadow: string
  strokes: NonNullable<TextOverlayStyle["strokes"]>
  dropShadows: NonNullable<TextOverlayStyle["dropShadows"]>
  animation: TextOverlayStyle["animation"]
};

/**
 * TextOverlayStyle を clipProps JSON 用のプレーンオブジェクトに変換する。
 * optional フィールドにはデフォルト値を充填して、生成コードが常に確定値を持つようにする。
 */
export function encodeTextOverlay(overlay: TextOverlayStyle): TextOverlayClipProps {
  return {
    text: overlay.text,
    fontSize: overlay.fontSize,
    fontFamily: overlay.fontFamily,
    fontWeight: overlay.fontWeight,
    color: overlay.color,
    backgroundColor: overlay.backgroundColor,
    backgroundOpacity: overlay.backgroundOpacity,
    ...(overlay.backgroundPaddingX != null && { backgroundPaddingX: overlay.backgroundPaddingX }),
    ...(overlay.backgroundPaddingY != null && { backgroundPaddingY: overlay.backgroundPaddingY }),
    textAlign: overlay.textAlign,
    position: overlay.position,
    rotation: overlay.rotation ?? 0,
    textShadow: overlay.textShadow ?? "none",
    strokes: overlay.strokes ?? [],
    dropShadows: overlay.dropShadows ?? [],
    animation: overlay.animation,
  };
}
