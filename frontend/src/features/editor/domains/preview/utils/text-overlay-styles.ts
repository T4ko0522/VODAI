import type * as React from "react";
import type { TextDropShadow, TextOverlayStyle, TextStroke } from "../../../types";

/** ドロップシャドウ配列を CSS filter 文字列に変換 */
export function buildDropShadowFilter(shadows: TextDropShadow[]): string {
  if (shadows.length === 0)
    return "none";
  return shadows
    .map(s => `drop-shadow(${s.offsetX}px ${s.offsetY}px ${s.blur}px ${s.color})`)
    .join(" ");
}

/** フチ（ストローク）レイヤーを生成するための共通スタイル */
export function buildStrokeLayerStyle(
  overlay: TextOverlayStyle,
  stroke: TextStroke,
  zIndex: number,
): React.CSSProperties {
  return {
    position: "absolute",
    inset: 0,
    fontSize: overlay.fontSize,
    fontFamily: overlay.fontFamily,
    fontWeight: overlay.fontWeight,
    textAlign: overlay.textAlign,
    padding: "0.25em 0.5em",
    whiteSpace: "pre-wrap",
    color: stroke.color,
    WebkitTextStroke: `${stroke.width}px ${stroke.color}`,
    paintOrder: "stroke fill",
    zIndex,
    pointerEvents: "none",
  };
}
