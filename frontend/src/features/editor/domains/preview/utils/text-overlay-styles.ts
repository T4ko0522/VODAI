import type * as React from "react";
import type { TextDropShadow, TextOverlayStyle, TextStroke } from "../../../types";

export const TEXT_LAYER_TYPOGRAPHY = {
  display: "block",
  lineHeight: 1.2,
  letterSpacing: "normal",
  padding: "0.25em 0.5em",
  whiteSpace: "pre-wrap",
  overflowWrap: "break-word",
} as const;

/** ドロップシャドウ配列を CSS filter 文字列に変換 */
export function buildDropShadowFilter(shadows: TextDropShadow[]): string {
  if (shadows.length === 0)
    return "none";
  return shadows
    .map(s => `drop-shadow(${s.offsetX}px ${s.offsetY}px ${s.blur}px ${s.color})`)
    .join(" ");
}

/**
 * Remotion レンダーと編集オーバーレイで共有するテキストレイヤーの組版スタイル。
 * 本文とストロークが同一ボックスで重なるために、レイアウトへ影響する値をここへ集約する。
 */
export function buildTextLayerTypography(
  overlay: TextOverlayStyle,
  fontSize: number = overlay.fontSize,
): React.CSSProperties {
  return {
    ...TEXT_LAYER_TYPOGRAPHY,
    fontSize,
    fontFamily: overlay.fontFamily,
    fontWeight: overlay.fontWeight,
    textAlign: overlay.textAlign,
  };
}

/** テキスト本文レイヤーを生成するための共通スタイル */
export function buildTextBodyLayerStyle(
  overlay: TextOverlayStyle,
  zIndex: number,
  textShadow: string,
  backgroundColor: string,
  fontSize: number = overlay.fontSize,
): React.CSSProperties {
  return {
    position: "relative",
    ...buildTextLayerTypography(overlay, fontSize),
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
): React.CSSProperties {
  return {
    position: "absolute",
    inset: 0,
    ...buildTextLayerTypography(overlay, fontSize),
    color: stroke.color,
    WebkitTextStroke: `${stroke.width}px ${stroke.color}`,
    paintOrder: "stroke fill",
    zIndex,
    pointerEvents: "none",
  };
}
