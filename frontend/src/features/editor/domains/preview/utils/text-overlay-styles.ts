import type * as React from "react";
import type { TextDropShadow, TextOverlayStyle, TextStroke } from "../../../types";
import { DEFAULT_PADDING_EM } from "../../../constants";

export const TEXT_LAYER_TYPOGRAPHY = {
  display: "block",
  lineHeight: 1.2,
  letterSpacing: "normal",
  // 自動折り返しはしない。改行はユーザーの明示的な改行 (\n) のみ（フォント拡大でコンテナ幅により折り返される挙動を防ぐ）
  whiteSpace: "pre",
} as const;

/** backgroundPaddingX/Y 未指定時の従来デフォルト padding（フォントサイズに追従する em 指定。係数は DEFAULT_PADDING_EM） */
export const DEFAULT_TEXT_BOX_PADDING = `${DEFAULT_PADDING_EM.Y}em ${DEFAULT_PADDING_EM.X}em`;

/** ドロップシャドウ配列を CSS filter 文字列に変換 */
export function buildDropShadowFilter(shadows: TextDropShadow[]): string {
  if (shadows.length === 0)
    return "none";
  return shadows
    .map(s => `drop-shadow(${s.offsetX}px ${s.offsetY}px ${s.blur}px ${s.color})`)
    .join(" ");
}

/**
 * テキスト背景ボックスの padding を決定する。
 * - 両方未指定: 従来どおりフォントサイズに追従する em 指定を返す。
 * - どちらか一方でも指定あり: 指定された軸はその px 値、未指定の軸は fontSize 由来のデフォルト
 *   (X = fontSize * 0.5, Y = fontSize * 0.25 — em デフォルトの px 換算) を使う。
 * `scale` はプレビュー表示スケールに px 値を追従させるための係数。
 */
export function getTextBoxPadding(overlay: TextOverlayStyle, scale: number = 1): string {
  if (overlay.backgroundPaddingX == null && overlay.backgroundPaddingY == null)
    return DEFAULT_TEXT_BOX_PADDING;

  const paddingX = overlay.backgroundPaddingX ?? overlay.fontSize * DEFAULT_PADDING_EM.X;
  const paddingY = overlay.backgroundPaddingY ?? overlay.fontSize * DEFAULT_PADDING_EM.Y;
  return `${paddingY * scale}px ${paddingX * scale}px`;
}

/**
 * Remotion レンダーと編集オーバーレイで共有するテキストレイヤーの組版スタイル。
 * 本文とストロークが同一ボックスで重なるために、レイアウトへ影響する値をここへ集約する。
 */
export function buildTextLayerTypography(
  overlay: TextOverlayStyle,
  fontSize: number = overlay.fontSize,
  paddingScale: number = 1,
): React.CSSProperties {
  return {
    ...TEXT_LAYER_TYPOGRAPHY,
    fontSize,
    fontFamily: overlay.fontFamily,
    fontWeight: overlay.fontWeight,
    textAlign: overlay.textAlign,
    padding: getTextBoxPadding(overlay, paddingScale),
  };
}

/** テキスト本文レイヤーを生成するための共通スタイル */
export function buildTextBodyLayerStyle(
  overlay: TextOverlayStyle,
  zIndex: number,
  textShadow: string,
  backgroundColor: string,
  fontSize: number = overlay.fontSize,
  paddingScale: number = 1,
): React.CSSProperties {
  return {
    position: "relative",
    ...buildTextLayerTypography(overlay, fontSize, paddingScale),
    color: overlay.color,
    backgroundColor,
    textShadow,
    zIndex,
  };
}

/** フチ（ストローク）レイヤーを生成するための共通スタイル */
export function buildStrokeLayerStyle(
  overlay: TextOverlayStyle,
  stroke: TextStroke,
  zIndex: number,
  fontSize: number = overlay.fontSize,
  paddingScale: number = 1,
): React.CSSProperties {
  return {
    position: "absolute",
    inset: 0,
    ...buildTextLayerTypography(overlay, fontSize, paddingScale),
    color: stroke.color,
    WebkitTextStroke: `${stroke.width}px ${stroke.color}`,
    paintOrder: "stroke fill",
    zIndex,
    pointerEvents: "none",
  };
}
