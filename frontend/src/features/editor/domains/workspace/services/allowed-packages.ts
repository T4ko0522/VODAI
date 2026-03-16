// ---------------------------------------------------------------------------
// Allowed Packages — ワークスペースで使用可能なパッケージのホワイトリスト
// ---------------------------------------------------------------------------

export type AllowedPackage = {
  name: string
  /** package.json に書き込む推奨バージョン */
  version: string
  description: string
  /**
   * true = ホストアプリにバンドル済みで常に import できる（CDN フェッチ不要）。
   */
  builtin?: boolean
};

export const ALLOWED_PACKAGES: AllowedPackage[] = [
  // --- Built-in (STATIC_MODULES に含まれる、CDN フェッチ不要) ---
  { name: "react", version: "^18.3.1", description: "UIライブラリ", builtin: true },
  { name: "react-dom", version: "^18.3.1", description: "React DOM", builtin: true },
  { name: "remotion", version: "^4.0.0", description: "動画コンポジション", builtin: true },
  { name: "@remotion/player", version: "^4.0.0", description: "Remotion Player", builtin: true },
  { name: "@remotion/motion-blur", version: "^4.0.0", description: "モーションブラー", builtin: true },
  { name: "@remotion/transitions", version: "^4.0.0", description: "トランジション", builtin: true },
  { name: "@remotion/captions", version: "^4.0.0", description: "字幕", builtin: true },
  { name: "@remotion/media-utils", version: "^4.0.0", description: "メディアユーティリティ", builtin: true },
  { name: "@remotion/google-fonts", version: "^4.0.0", description: "Google Fonts", builtin: true },
  { name: "@remotion/three", version: "^4.0.0", description: "ThreeCanvas コンポーネント", builtin: true },
  { name: "typescript", version: "^5.5.0", description: "TypeScript", builtin: true },
  { name: "tailwindcss", version: "^4.0.0", description: "CSSフレームワーク", builtin: true },
  { name: "framer-motion", version: "^11.0.0", description: "高品質アニメーション", builtin: true },
  { name: "gsap", version: "^3.12.0", description: "高性能アニメーション", builtin: true },
  { name: "three", version: "^0.170.0", description: "3Dグラフィックスライブラリ", builtin: true },
];

/** パッケージ名 → AllowedPackage のルックアップ */
export const ALLOWED_PACKAGE_MAP: ReadonlyMap<string, AllowedPackage> = new Map(
  ALLOWED_PACKAGES.map(pkg => [pkg.name, pkg]),
);
