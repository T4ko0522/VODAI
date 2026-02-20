# インブラウザバンドラーによるワークスペースコードのライブプレビュー 設計書

## 1. 概要

現在の Remotion プレビューは `parseRemotionCodeToTimeline()` による正規表現パースで `<Sequence>`, `<OffthreadVideo>` 等を抽出し、ハードコードされた `MainComposition` → `ClipSequence` で描画している。CSS ファイル、インラインスタイル、カスタムコンポーネント、条件分岐等は**一切反映されない**。

本設計では **Sucrase** を使ったインブラウザトランスパイラ + カスタムモジュールシステムを構築し、ユーザーのワークスペースコードを**実際にコンパイル・実行**して Remotion Player に描画する。

---

## 2. 現状の問題

### 2.1 現在のプレビューパイプライン

```
Monaco Editor (仮想FS)
  ↓ workspaceFiles 変更
parseRemotionCodeToTimeline()  ← 正規表現で静的パース
  ↓
<Sequence>, <OffthreadVideo>, <Img>, <Audio>, <h1>〜<p> を抽出
  ↓
setMedia / setTracks / setTimelineClips
  ↓
MainComposition → ClipSequence がハードコードされた描画ロジックで表示
```

### 2.2 反映されないもの

- CSS ファイル（通常 CSS, CSS Modules）
- インラインスタイル (`style={{ color: "red" }}`) の変更
- 条件分岐・ループで動的に生成される要素
- カスタムコンポーネントの呼び出し
- CSS 変数やグローバル CSS

### 2.3 目標とするプレビューパイプライン

```
Monaco Editor (仮想FS)
  ↓ workspaceFiles 変更 (500ms デバウンス)
buildWorkspace()  ← Sucrase + カスタムモジュールシステム
  ├─ TSX/TS → JS (Sucrase トランスパイル)
  ├─ CSS → <style> タグインジェクト
  ├─ CSS Modules → スコープ付き CSS + クラスマッピング
  └─ new Function() でモジュール実行
  ↓
BuildResult { Component, error, cleanup }
  ↓
Remotion <Player component={userComponent} />  ← ユーザーのコンポーネントを直接描画
```

---

## 3. 技術選定

### 3.1 Sucrase

- **サイズ**: ~100KB gzipped
- **速度**: Babel の約10倍高速
- **ブラウザ互換**: ネイティブ JavaScript 実装、WASM 不要
- **機能**: TypeScript/JSX トランスパイル、ESM → CJS 変換
- **jsxRuntime**: `"automatic"` サポート（React 17+ の jsx-runtime 対応）

### 3.2 カスタムモジュールシステム

`new Function()` ベースのモジュール実行エンジン。Node.js の CJS (CommonJS) と同等の `require/module.exports` セマンティクスを提供。

**選定理由**:
- esbuild-wasm: 数 MB の WASM バイナリが必要で初回ロードが遅い
- @babel/standalone: 1MB+ で Sucrase より低速
- iframe サンドボックス: Remotion コンテキスト共有が困難

### 3.3 CSS Modules スコーピング

正規表現ベースの軽量 CSS Modules 実装。クラスセレクタにファイルパスのハッシュを付与してスコーピング。

---

## 4. 変更対象ファイル

| ファイル | 変更種別 | 説明 |
|---------|---------|------|
| `frontend/package.json` | 修正 | `sucrase` 依存追加 |
| `frontend/src/features/editor/utils/workspace-bundler.ts` | **新規** | インブラウザバンドラー本体 |
| `frontend/src/features/editor/components/editor.tsx` | 修正 | デバウンスビルド + userComponent 管理 |
| `frontend/src/features/editor/components/preview-player.tsx` | 修正 | userComponent レンダリング + エラー表示 |

---

## 5. 詳細設計

### 5.1 workspace-bundler.ts (新規)

#### API

```ts
export type BuildResult = {
  Component: React.ComponentType<Record<string, unknown>> | null
  error: string | null
  cleanup: () => void  // 注入された <style> タグの除去
}

export function buildWorkspace(files: Map<string, WorkspaceFile>): BuildResult
```

#### A. 外部モジュール登録

ホストアプリから以下のモジュールをユーザーコードに提供:

| モジュール | 内容 |
|-----------|------|
| `react` | React 本体 |
| `react/jsx-runtime` | JSX 自動トランスフォーム用 |
| `react/jsx-dev-runtime` | 開発モード JSX |
| `remotion` | AbsoluteFill, Sequence, OffthreadVideo, Audio, Img, useVideoConfig, useCurrentFrame 等 |
| `@remotion/player` | Player, PlayerRef 等 |

```ts
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as jsxDevRuntime from "react/jsx-dev-runtime";
import * as Remotion from "remotion";
import * as RemotionPlayer from "@remotion/player";
```

全て静的 ESM import で Next.js バンドラーがビルド時に解決する。

#### B. パス解決

1. **ベアスペシファイア** (`"remotion"`, `"react"`) → 外部モジュールレジストリを検索
2. **相対パス** (`"./Composition.module.css"`, `"../utils/helper"`) → インポート元ディレクトリからの相対解決
3. **拡張子フォールバック**: `.tsx` → `.ts` → `.jsx` → `.js` → `.css`
4. **index フォールバック**: `"./dir"` → `"./dir/index.tsx"` 等

#### C. CSS 処理

**通常 CSS** (`.css`):
- `<style data-vodai-ws="{path}">` として `document.head` にインジェクト
- モジュールとしては空オブジェクトをエクスポート

**CSS Modules** (`.module.css`):
1. クラスセレクタ `.className` を正規表現 `/\.([a-zA-Z_][\w-]*)/g` で検出
2. スコープ名生成: `${className}_${shortHash(filePath)}` (6文字ハッシュ)
3. CSS テキスト内のセレクタを置換
4. スコープ済み CSS を `<style>` タグにインジェクト
5. クラスマッピングオブジェクトを `default` エクスポート

**例**: `src/Composition.module.css`
```css
/* 入力 */
.container { background-color: #000; }
.title { color: #fff; }

/* 出力 (hash = "k2f9a1") */
.container_k2f9a1 { background-color: #000; }
.title_k2f9a1 { color: #fff; }

/* エクスポート */
{ default: { container: "container_k2f9a1", title: "title_k2f9a1" } }
```

**クリーンアップ**: `cleanupStyles()` でビルドごとに全 `<style>` タグを除去してから再インジェクト。スタイルの蓄積を防止。

#### D. トランスパイル

```ts
import { transform } from "sucrase";

transform(code, {
  transforms: ["typescript", "jsx", "imports"],
  jsxRuntime: "automatic",
  filePath,
})
```

| トランスフォーム | 役割 |
|----------------|------|
| `typescript` | 型アノテーション除去 |
| `jsx` | JSX → `require("react/jsx-runtime").jsx(...)` 変換 |
| `imports` | ESM `import/export` → CJS `require/module.exports` 変換 |

#### E. モジュール実行エンジン

```ts
const factory = new Function(
  "require", "module", "exports", "__filename",
  transpiledCode
);
factory(localRequire, moduleObj, exportsObj, resolvedPath);
```

- **モジュールキャッシュ**: `Map<string, Record<string, unknown>>` で同一パスの二重実行を防止
- **循環依存保護**: 実行前にキャッシュをプリポピュレート（Node.js CJS と同じ挙動で部分エクスポートを返却）
- **エラー分離**: モジュールごとに try/catch、ファイルパス付きエラーメッセージ
- **キャッシュ無効化**: ビルドごとにキャッシュを完全リビルド（500ms デバウンスで許容範囲）

#### F. エントリーポイント解決

1. `src/Composition.tsx` を仮想 FS から探す
2. トランスパイル → 実行
3. `exports.Composition` (named export) または `exports.default` を React コンポーネントとして返却
4. 見つからなければ `{ Component: null, error: "No Composition or default export found" }` を返却

### 5.2 editor.tsx 変更

#### 新規 state

```ts
const [userComponent, setUserComponent] = useState<React.ComponentType | null>(null)
const [buildError, setBuildError] = useState<string | null>(null)
const cleanupRef = useRef<(() => void) | null>(null)
```

#### デバウンスビルド useEffect

```ts
useEffect(() => {
  if (workspaceFiles.size === 0) return;
  const timeoutId = setTimeout(() => {
    cleanupRef.current?.();
    const result = buildWorkspace(workspaceFiles);
    cleanupRef.current = result.cleanup;
    if (result.Component) {
      setUserComponent(() => result.Component);
      setBuildError(null);
    } else {
      setBuildError(result.error);
      // エラー時は最後の成功コンポーネントを維持
    }
  }, 500);
  return () => clearTimeout(timeoutId);
}, [workspaceFiles]);
```

**注意**: `setUserComponent(() => result.Component)` — React が関数を state updater と誤解しないよう updater form を使用。

#### 既存 parseRemotionCodeToTimeline は維持

タイムラインパネルのクリップデータ（media, tracks, clips）を引き続き提供するため、既存の正規表現パーサーは残す。プレビュー描画のみ新システムに切り替え。

#### PreviewPlayer への新規 props

```tsx
<PreviewPlayer
  // ...existing props...
  userComponent={userComponent}
  buildError={buildError}
/>
```

### 5.3 preview-player.tsx 変更

#### 新規 Props

```ts
userComponent?: React.ComponentType<Record<string, unknown>> | null
buildError?: string | null
```

#### Player コンポーネントの条件切り替え

```tsx
<Player
  component={userComponent ?? MainComposition}
  inputProps={userComponent ? {} : playerInputProps}
  // ...rest unchanged...
/>
```

- `userComponent` あり → ユーザーのコンポーネントを直接描画（自己完結型、CSS も含む）
- `userComponent` なし → 既存の `MainComposition` + `ClipSequence` にフォールバック

#### ビルドエラーオーバーレイ

プレビュー領域の下部に半透明のエラーパネルを重ねて表示。最後の成功コンポーネントは描画を維持。

```tsx
{buildError && (
  <div className="pointer-events-none absolute inset-0 z-40 flex items-end justify-center p-4">
    <div className="pointer-events-auto max-h-40 w-full max-w-2xl overflow-auto
                    rounded-lg border border-red-500/30 bg-red-950/90 p-4 backdrop-blur-sm">
      <p className="mb-1 text-xs font-medium text-red-400">Build Error</p>
      <pre className="font-mono text-xs whitespace-pre-wrap text-red-300">{buildError}</pre>
    </div>
  </div>
)}
```

---

## 6. モジュール実行フロー（詳細ウォークスルー）

デフォルトテンプレートの `src/Composition.tsx`:

```tsx
import { AbsoluteFill } from "remotion";
import styles from "./Composition.module.css";

export const Composition = () => (
  <AbsoluteFill className={styles.container}>
    <h1 className={styles.title}>Hello, Remotion!</h1>
  </AbsoluteFill>
);
```

### 実行フロー

1. `buildWorkspace(files)` が呼び出される
2. エントリーポイント `src/Composition.tsx` を発見
3. Sucrase がトランスパイル → CJS 形式の JavaScript を生成:
   ```js
   var _remotion = require("remotion");
   var _CompositionModuleCss = require("./Composition.module.css");
   // ... JSX → require("react/jsx-runtime").jsx() 呼び出し
   exports.Composition = () => { ... };
   ```
4. `require("remotion")` → 外部モジュールレジストリから Remotion オブジェクトを返却
5. `require("./Composition.module.css")` → CSS Modules 処理:
   - `.container` → `.container_k2f9a1`, `.title` → `.title_k2f9a1`
   - スコープ済み CSS を `<style>` タグとして `<head>` にインジェクト
   - `{ default: { container: "container_k2f9a1", title: "title_k2f9a1" } }` を返却
6. `require("react/jsx-runtime")` → 外部モジュールレジストリから jsx-runtime を返却
7. モジュール実行完了 → `exports.Composition` をコンポーネントとして取得
8. `editor.tsx` が `setUserComponent(() => Composition)` でステートに保存
9. `PreviewPlayer` が `<Player component={userComponent} />` でレンダリング
10. Remotion Player がユーザーの `Composition` コンポーネントを描画 → スコープ済み CSS が適用される

---

## 7. エッジケースと対処

| ケース | 対処 |
|--------|------|
| エントリーファイル (`src/Composition.tsx`) 不在 | `Component: null, error` を返却 → MainComposition フォールバック |
| TypeScript/JSX 構文エラー | Sucrase がファイル名+行番号付きエラーをスロー → BuildResult.error に格納 |
| ランタイムエラー（未定義変数等） | `new Function` 実行を try/catch → ファイルパス付きエラーメッセージ |
| 未知の bare import (`lodash` 等) | `"Module not found: lodash (imported from src/...)"` エラー |
| 循環依存 | キャッシュプリポピュレートで Node.js CJS 互換の部分エクスポートを返却 |
| CSS コメント内のセレクタ誤変換 | v1 では許容（ワークスペースは制御された環境） |
| `<style>` タグの蓄積 | ビルドごとに全タグを除去してから再インジェクト |
| 高速タイピング中の過剰ビルド | 500ms setTimeout デバウンスで最後の変更のみビルド |
| CSP (Content-Security-Policy) | `new Function` は `unsafe-eval` が必要。エディタページのみ許可する想定 |
| React state に関数を保存 | `setUserComponent(() => comp)` で updater form を使用 |
| Remotion hooks (`useCurrentFrame` 等) | Remotion Player コンテキスト内で実行されるため正常動作 |

---

## 8. セキュリティ考慮

- **`new Function`**: ユーザー自身のコードを実行するため、XSS リスクは自己責任。他ユーザーのコードを実行する場合は iframe サンドボックスが必要（将来課題）
- **CSP**: `unsafe-eval` がエディタページで必要。Next.js の `next.config.js` で該当ページのみ許可
- **DOM アクセス**: ユーザーコードは `document`, `window` にアクセス可能。現時点ではエディタは認証済みユーザー専用のため許容

---

## 9. 将来の拡張

- **インクリメンタルビルド**: 変更されたファイルのみ再トランスパイル（現在は全キャッシュリビルド）
- **Source Map**: Sucrase の sourceMap オプションでデバッグ体験向上
- **追加外部モジュール**: `framer-motion`, `three.js` 等の一般的なライブラリの提供
- **iframe サンドボックス**: マルチユーザー環境でのコード隔離
- **Web Worker**: ビルド処理をメインスレッドからオフロード
- **エラーの行番号マッピング**: トランスパイル前後の行番号対応

---

## 10. 検証方法

1. ブラウザでエディタを開き、`src/Composition.tsx` を選択
2. プレビュータブに切り替え → 黒背景に白い "Hello, Remotion!" が表示される
3. `src/Composition.module.css` の `background-color` を `#000` → `#336` に変更
4. 500ms 後にプレビューの背景色が変わることを確認
5. `.title` の `color` を変更 → テキスト色が反映されることを確認
6. `src/Composition.tsx` で JSX を変更（テキスト変更、要素追加）→ プレビューに反映
7. 構文エラーを意図的に入力 → エラーオーバーレイが表示され、最後の成功状態が維持される
8. エラーを修正 → エラーオーバーレイが消え、プレビューが更新される
