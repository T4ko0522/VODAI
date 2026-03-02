// ---------------------------------------------------------------------------
// Allowed Packages — ワークスペースで使用可能なパッケージのホワイトリスト
// ---------------------------------------------------------------------------

export type PackageCategory
  = | "remotion"
    | "animation"
    | "3d"
    | "utilities"
    | "icons";

export type AllowedPackage = {
  name: string
  /** package.json に書き込む推奨バージョン */
  version: string
  description: string
  category: PackageCategory
  /**
   * true = ホストアプリにバンドル済みで常に import できる（CDN フェッチ不要）。
   * ただし companion パッケージが必要な場合は `group` を参照。
   */
  builtin?: boolean
  /**
   * true = STATIC_MODULES に含まれているため CDN フェッチは不要だが、
   * 単体では動作せず `group` 内の他パッケージと合わせて使う。
   * パネル上では CDN フェッチパッケージと一緒にグループ表示する。
   */
  bundled?: boolean
  /**
   * 同じ group 文字列を持つパッケージは UI 上でセットとして扱う。
   * グループ内の CDN パッケージを有効にすると bundled パッケージも
   * package.json に追加される（逆も同様）。
   */
  group?: string
};

export const ALLOWED_PACKAGES: AllowedPackage[] = [
  // --- Built-in (常時有効、CDN フェッチ不要) ---
  { name: "react", version: "^18.3.1", description: "UIライブラリ", category: "utilities", builtin: true },
  { name: "react-dom", version: "^18.3.1", description: "React DOM", category: "utilities", builtin: true },
  { name: "remotion", version: "^4.0.0", description: "動画コンポジション", category: "remotion", builtin: true },
  { name: "@remotion/player", version: "^4.0.0", description: "Remotion Player", category: "remotion", builtin: true },
  { name: "@remotion/motion-blur", version: "^4.0.0", description: "モーションブラー", category: "remotion", builtin: true },
  { name: "@remotion/transitions", version: "^4.0.0", description: "トランジション", category: "remotion", builtin: true },
  { name: "@remotion/captions", version: "^4.0.0", description: "字幕", category: "remotion", builtin: true },
  { name: "@remotion/media-utils", version: "^4.0.0", description: "メディアユーティリティ", category: "remotion", builtin: true },
  { name: "@remotion/google-fonts", version: "^4.0.0", description: "Google Fonts", category: "remotion", builtin: true },
  { name: "typescript", version: "^5.5.0", description: "TypeScript", category: "utilities", builtin: true },
  { name: "tailwindcss", version: "^4.0.0", description: "CSSフレームワーク", category: "utilities", builtin: true },

  // --- Optional (esm.sh 経由で CDN フェッチ) ---
  { name: "framer-motion", version: "^11.0.0", description: "高品質アニメーション", category: "animation" },
  { name: "motion", version: "^11.0.0", description: "モーションライブラリ", category: "animation" },
  { name: "gsap", version: "^3.12.0", description: "高性能アニメーション", category: "animation" },
  { name: "anime", version: "^3.2.0", description: "軽量アニメーション", category: "animation" },

  // 3D — @remotion/three (バンドル済み) と three (CDN) はセットで使う
  {
    name: "@remotion/three",
    version: "^4.0.0",
    description: "ThreeCanvas コンポーネント（three.js が必須）",
    category: "3d",
    bundled: true,
    group: "remotion-three",
  },
  {
    name: "three",
    version: "^0.170.0",
    description: "3Dグラフィックスライブラリ（@remotion/three と組み合わせて使用）",
    category: "3d",
    group: "remotion-three",
  },

  { name: "recharts", version: "^2.13.0", description: "React チャートライブラリ", category: "utilities" },
  { name: "clsx", version: "^2.1.0", description: "クラス名ユーティリティ", category: "utilities" },
  { name: "date-fns", version: "^3.6.0", description: "日付操作ライブラリ", category: "utilities" },
  { name: "lucide-react", version: "^0.460.0", description: "アイコンセット", category: "icons" },
];

/** パッケージ名 → AllowedPackage のルックアップ */
export const ALLOWED_PACKAGE_MAP: ReadonlyMap<string, AllowedPackage> = new Map(
  ALLOWED_PACKAGES.map(pkg => [pkg.name, pkg]),
);

export const CATEGORY_LABELS: Record<PackageCategory, string> = {
  "remotion": "Remotion",
  "animation": "アニメーション",
  "3d": "3D / グラフィックス",
  "utilities": "ユーティリティ",
  "icons": "アイコン",
};
