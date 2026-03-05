/**
 * テンプレート用画像の公開URL（public/ 配下）。
 * バイナリは TS に埋め込まず、静的ファイルを runtime に fetch して dataUrl 化する。
 */
export const TEMPLATE_ASSET_PATHS = {
  remotionPng: "/editor-templates/remotion.png",
  vodaiPng: "/editor-templates/vodai.png",
} as const;
