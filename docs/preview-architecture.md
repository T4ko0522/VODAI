# ワークスペース プレビュー アーキテクチャ

ワークスペースのコード編集からプレビュー表示までの実行フローと、ブラウザ内バンドルの制約をまとめる。

初期設計は [`../in-browser-bundler-design.md`](../in-browser-bundler-design.md) を参照。本書は実装後の現状を記録する。

---

## 1. 全体フロー

```
User edits code in Monaco Editor
        ↓
CodeEditor.handleChange()
        ↓
workspace-store.updateFile(path, content)    ← Zustand state 更新
        ↓                       ↓
useEditorRuntime          subscribe → saveWorkspace()
  useEffect 検知             (1秒 debounce, IndexedDB 永続化)
  500ms debounce
        ↓
buildWorkspace(files)        ← ブラウザ内バンドラー
        ↓
BuildResult { Component, error, cleanup }
        ↓
applyBuildResult()
  → setUserComponent(Component)
  → setBuildError(error)
        ↓
PreviewPlayer
  userComponent あり → <Player component={userComponent} />
  userComponent なし → <Player component={MainComposition} />
        ↓
Remotion Player がレンダリング
```

### 関連ファイル

| ファイル | 役割 |
|---------|------|
| `stores/workspace-store.ts` | ファイル状態管理 (Zustand) + IndexedDB 自動保存 |
| `components/code-editor.tsx` | Monaco Editor ラッパー |
| `hooks/use-editor-runtime.ts` | ファイル変更検知 → buildWorkspace トリガー (500ms debounce) |
| `utils/workspace-bundler.ts` | ブラウザ内バンドラー本体 |
| `utils/cdn-module-loader.ts` | esm.sh CDN からの外部パッケージ動的ロード |
| `components/preview-player.tsx` | Remotion Player + エラーオーバーレイ |

---

## 2. buildWorkspace 詳細

`buildWorkspace(files)` はブラウザ内で以下の処理を同期的に実行する。

### 2.1 Tailwind CDN セットアップ

```
package.json の dependencies.tailwindcss からバージョン検出
        ↓
setupTailwindBrowser(majorVersion)    ← 初回のみ実行 (冪等)
  ├ <script src="https://cdn.tailwindcss.com"> を head に注入
  └ MutationObserver を設置
        ↓
applyTailwindConfig(files)            ← 毎回実行
  └ tailwind.config.js を parse → window.tailwind.config に反映
```

**Tailwind CDN の動作原理**:
- PostCSS を使わない。JavaScript ランタイム JIT コンパイラ
- DOM 内のクラス名を検出し、対応する CSS を `<style>` タグに動的生成
- Node.js ビルドパイプラインが不要なため、ブラウザ内プレビューに適する

**CSS スコーピング**:
- MutationObserver が Tailwind の生成した `<style>` を検知
- 元の `<style>` を `media="not all"` で無効化（グローバル汚染防止）
- `scopeGlobalCss()` でセレクタに `[data-vodai-preview-root="workspace"]` を前置
- プレビュー領域だけに Tailwind CSS が適用される

### 2.2 外部モジュール解決

ユーザーコード内の `import` は 2 種類のソースから解決される。

**静的モジュール (STATIC_MODULES)**:
ホストアプリに同梱されたモジュール。ビルド時に Next.js が解決済み。

| モジュール | 内容 |
|-----------|------|
| `react`, `react/jsx-runtime`, `react/jsx-dev-runtime` | React 本体 + JSX ランタイム |
| `remotion` | AbsoluteFill, Sequence 等 |
| `@remotion/player` | Player コンポーネント |
| `@remotion/three`, `@remotion/motion-blur` | Remotion サブパッケージ |
| `@remotion/transitions`, `@remotion/captions` | 同上 |
| `@remotion/media-utils`, `@remotion/google-fonts` | 同上 |

**CDN モジュール (esm.sh)**:
`package.json` の `dependencies` に記載された、静的モジュールに含まれないパッケージ。

```
package.json の dependencies をパース
        ↓
BUILTIN_PACKAGES に含まれないものを抽出
        ↓
Promise.allSettled で並列フェッチ
  └ await import(`https://esm.sh/${name}@${version}`)
        ↓
moduleCache にキャッシュ
```

### 2.3 モジュール実行エンジン

エントリポイント `src/Composition.tsx` から依存を再帰的に解決・実行する。

```
executeModules("src/Composition.tsx", files, externalModules)
        ↓
localRequire(specifier, importerPath)
  │
  ├ ベアスペシファイア ("remotion") → externalModules から返却
  │
  └ 相対パス ("./styles/global.css") → ワークスペースファイル検索
      │
      ├ .css ファイル:
      │   ├ .module.css → processCssModules() でスコープ付与
      │   └ 通常 .css   → scopeGlobalCss() でプレビュースコープ付与
      │   → <style data-vodai-ws="..."> として head に注入
      │
      └ .ts/.tsx/.js/.jsx ファイル:
          ├ sucrase.transform() でトランスパイル
          │   transforms: ["typescript", "jsx", "imports"]
          │   jsxRuntime: "automatic"
          │
          └ new Function("require", "module", "exports", ..., code)
              → factory(requireFn, moduleObj, exportsObj, filePath)
              → 再帰的に require が呼ばれ、依存グラフを走破
```

### 2.4 コンポーネント抽出

```
exports = executeModules(ENTRY_POINT, files, externalModules)
        ↓
Component = exports.Composition ?? exports.default
        ↓
if (!Component || typeof Component !== "function")
  → error: "No Composition or default export found"
```

---

## 3. CSS の適用経路

ワークスペースの CSS は 3 つの経路でプレビューに適用される。

### 3.1 通常の CSS ファイル (global.css 等)

```
import "./styles/global.css"
        ↓
scopeGlobalCss(content)
  :root → [data-vodai-preview-root="workspace"]
  .class → [data-vodai-preview-root="workspace"] .class
        ↓
<style data-vodai-ws="src/styles/global.css"> として head に注入
```

### 3.2 CSS Modules (.module.css)

```
import styles from "./Composition.module.css"
        ↓
processCssModules(css, filePath)
  .container → .container_k2f9a1  (ファイルパスハッシュで一意化)
        ↓
scopeGlobalCss(scopedCss)
        ↓
<style data-vodai-ws="..."> として head に注入
exports = { default: { container: "container_k2f9a1" } }
```

### 3.3 Tailwind ユーティリティクラス

```
Tailwind CDN が DOM のクラス名を検出
        ↓ (非同期)
<style> タグに CSS を生成・注入
        ↓
MutationObserver が検知
        ↓
元の <style> を media="not all" で無効化
scopeGlobalCss() で変換後、スコープ付き <style> に書き込み
```

### スコーピングの仕組み

全ての CSS は `[data-vodai-preview-root="workspace"]` セレクタで囲まれる。
プレビュー領域の DOM:

```html
<div data-vodai-preview-root="workspace">
  <Player component={Composition} />
    └ <AbsoluteFill className="flex justify-center items-center bg-bg">
        ...
      </AbsoluteFill>
</div>
```

これにより、ワークスペースの CSS がエディタ本体の UI を汚染しない。

---

## 4. 依存関係の対応範囲

ブラウザ内バンドルには構造的な限界がある。

### 4.1 対応可能

| カテゴリ | 例 | 解決方法 |
|---------|-----|----------|
| React / Remotion API | `react`, `remotion`, `@remotion/*` | STATIC_MODULES (ホストアプリ同梱) |
| 純粋な JS/TS ライブラリ | `lodash`, `date-fns`, `zod`, `clsx` | esm.sh CDN から動的 import |
| React コンポーネントライブラリ | `framer-motion`, `@react-three/fiber` | esm.sh CDN (ESM 互換の場合) |
| Tailwind CSS ユーティリティ | `bg-red-500`, `flex`, `text-lg` | CDN JIT ランタイム |
| CSS Modules | `.module.css` | 正規表現ベースのスコーピング |
| 通常の CSS | `.css` | `scopeGlobalCss()` でスコープ付与 |
| CSS カスタムプロパティ | `var(--color-bg)` | `:root` → スコープセレクタ置換 |
| JSON ファイル | `import data from "./data.json"` | 拡張子で判定し JSON.parse |

### 4.2 対応不可

| カテゴリ | 例 | 理由 |
|---------|-----|------|
| Node.js 組み込み API | `fs`, `path`, `crypto`, `child_process` | ブラウザに存在しない |
| ネイティブアドオン | `sharp`, `canvas`, `sqlite3`, `bcrypt` | C/C++ バイナリはブラウザで実行不可 |
| PostCSS プラグイン | `autoprefixer`, `@tailwindcss/postcss` | PostCSS ビルドパイプラインがない |
| Webpack/Vite プラグイン依存 | SVG ローダー、画像最適化等 | バンドラーが sucrase のみ |
| ESM 非対応パッケージ | 一部の古い CommonJS only ライブラリ | esm.sh で変換不可の場合がある |
| サーバーサイド専用 | DB ドライバ, `node-fetch`, `aws-sdk` | サーバー環境前提の API |
| WASM モジュール | `@ffmpeg/ffmpeg`, `sql.js` | WASM ロード・初期化のサポートなし |
| 環境変数 | `process.env.API_KEY` | `process` オブジェクトが存在しない |

### 4.3 部分的に対応

| カテゴリ | 制約 |
|---------|------|
| TypeScript | 型チェックなし（型アノテーション除去のみ） |
| パスエイリアス (`@/`) | 未対応。相対パスのみ |
| dynamic import (`import()`) | 未対応。静的 `import` のみ |
| Web Worker | `new Worker()` は動作するが、ワークスペースファイルの参照不可 |
| 画像・フォント | URL 参照のみ（ワークスペースファイルとしてのバンドルは不可） |

### 4.4 プレビューと本番レンダリングの棲み分け

```
┌──────────────────────────────┐    ┌──────────────────────────────┐
│  ブラウザ内プレビュー          │    │  本番レンダリング (Vast.ai)    │
├──────────────────────────────┤    ├──────────────────────────────┤
│  実行環境: ブラウザ            │    │  実行環境: Node.js            │
│  バンドラー: sucrase           │    │  バンドラー: Remotion SSR     │
│  CSS: Tailwind CDN JIT       │    │  CSS: PostCSS + Tailwind CLI │
│  モジュール: 静的 + esm.sh    │    │  モジュール: npm install 済み  │
│  制約: 上記の対応不可リスト    │    │  制約: なし（フル Node.js）    │
│  用途: リアルタイム編集確認    │    │  用途: 最終出力動画生成        │
│  速度: ~500ms (即時フィードバック) │ │  速度: 数分（フルレンダー）   │
└──────────────────────────────┘    └──────────────────────────────┘
```

プレビューで動作しないパッケージも、本番レンダリングでは Node.js 上で完全に動作する。
プレビューは「編集中の見た目確認」に特化した軽量環境であり、本番環境の完全な代替ではない。

---

## 5. パフォーマンス特性

### 5.1 デバウンス戦略

| 処理 | デバウンス | 目的 |
|------|-----------|------|
| コード編集 → ビルド | 500ms | タイピング中の過剰ビルド防止 |
| ファイル変更 → IndexedDB 保存 | 1000ms | 書き込み頻度の抑制 |

### 5.2 キャッシュ

| キャッシュ | ライフサイクル | 用途 |
|-----------|--------------|------|
| CDN モジュール (`moduleCache`) | セッション内 | 同一パッケージの再フェッチ防止 |
| ビルド内モジュール | ビルドごとにリセット | 循環依存保護 + 最新コード反映 |
| Tailwind CDN | `setupTailwindBrowser` の冪等性 | スクリプト再注入防止 |

### 5.3 ボトルネック

- **初回 CDN ロード**: esm.sh からのパッケージフェッチ (ネットワーク依存)
- **大量ファイル**: ファイル数が増えるとモジュール実行のオーバーヘッド増加
- **Tailwind CSS 生成**: DOM 変更後に非同期で CSS が生成されるため、一瞬スタイルなし状態が発生する可能性

---

## 6. セキュリティ

- `new Function()` でユーザーコードを実行するため `unsafe-eval` CSP が必要
- ユーザーコードは `document`, `window` にフルアクセス可能
- 現状はワークスペースがローカル（自分のコードを実行する前提）なので許容
- 他ユーザーのコードを実行する場合は iframe サンドボックスが必要（将来課題）
- `tailwind.config.js` のパースにも `new Function()` を使用（同じセキュリティ境界）
