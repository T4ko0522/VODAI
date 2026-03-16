/**
 * Google Fonts URL family params（iframe 等でも利用する共有定数）。
 */
export const GOOGLE_FONT_FAMILIES: string[] = [
  "Inter",
  "Noto+Sans+JP",
  "Noto+Serif+JP",
  "M+PLUS+1p",
  "Shippori+Mincho",
  "Kosugi+Maru",
  "Mochiy+Pop+One",
  "RocknRoll+One",
  "DotGothic16",
  "Rampart+One",
  "Yusei+Magic",
  "Reggae+One",
  "Stick",
  "Hachi+Maru+Pop",
  "Kaisei+Decol",
  "Potta+One",
  "Dela+Gothic+One",
  "WDXL+Lubrifont+JP+N",
];

/** Google Fonts の stylesheet URL（全フォント一括） */
export const GOOGLE_FONTS_URL = `https://fonts.googleapis.com/css2?${GOOGLE_FONT_FAMILIES.map(f => `family=${f}:wght@400;700`).join("&")}&display=swap`;
