# Editor ディレクトリ リファクタリング計画

> 対象: `frontend/src/features/editor/`
> 方針: **ハイブリッド構造** — 1 段目を責務（ドメイン）、2 段目を技術レイヤーで分割

---

## 1. 現状の問題

### 現在の構造

```
editor/
├── app.tsx                 # エントリポイント
├── types.ts                # 全型定義
├── constants.ts            # 全定数
├── components/             # 31 ファイル — コンテナ / プレゼンテーション混在
├── hooks/                  # 20 ファイル — 状態管理 / UI操作 / 統合ロジック / テスト混在
├── stores/                 # 8 ファイル  — workspace ストア + lock + autosave + テスト
├── utils/                  # 16 ファイル — ビルド / 永続化 / API / タイムライン計算 / テスト混在
├── remotion/               # 2 ファイル
├── context/                # 2 ファイル
├── data/                   # 空
└── workers/                # 1 ファイル
```

### 問題点

| # | 問題 | 具体例 |
|---|------|--------|
| 1 | **1 ディレクトリに異なるドメインが同居** | `components/` にタイムライン(8)、ワークスペース(3)、プレビュー(2)、レイアウト(5)、パネル(6)、共有 UI(7) が混在 |
| 2 | **1 機能の追跡に複数ディレクトリを横断** | タイムライン: `components/timeline*.tsx` + `hooks/use-timeline-*.ts` + `hooks/timeline-history.ts` + `utils/time.ts` + `utils/timeline-scale.ts` → 3 ディレクトリ |
| 3 | **ワークスペースが 4 ディレクトリに散在** | `components/code-editor.tsx` + `hooks/use-editor-runtime.ts` + `stores/workspace-*.ts` + `utils/workspace-*.ts` + `workers/` |
| 4 | **テスト配置が不統一** | hooks, stores, utils 各所にテストが分散 |
| 5 | **`utils/` が万能バケツ化** | ビルドシステム、API 通信、永続化、パーサー、ロガー、時間変換が全て同居 |
| 6 | **ドメイン内の技術レイヤーが不明** | `layout/` に `editor.tsx`(コンポーネント) と `use-shortcuts.ts`(フック) がフラットに混在（旧プラン） |

---

## 2. 設計方針: ハイブリッド構造

### 原則

```
1 段目: 責務（ドメイン）で分割  → 「何の機能か」が一目でわかる
2 段目: 技術レイヤーで分割      → 「どの種類のコードか」が一目でわかる
```

### 構造ルール

| レベル | 分割基準 | 例 |
|--------|----------|-----|
| **L0** (editor ルート) | `domains/` / `shared/` / `app/` の 3 領域 | `editor/domains/`, `editor/shared/`, `editor/app/` |
| **L1** (ドメイン) | 責務・機能単位 | `timeline/`, `workspace/`, `preview/` |
| **L2** (技術レイヤー) | 全ドメイン共通の内部構造 | `components/`, `hooks/`, `state/`, `utils/`, `services/` |

### なぜハイブリッドか

- **一貫性**: 全ドメインが同じ内部構造を持つ → 筋肉記憶が効く
- **境界の明示**: `domains/` / `shared/` / `app/` の 3 領域で役割が視覚的に分かる
- **ナビゲーション**: 「hooks を見たい → `domains/X/hooks/`」で常に統一
- **拡張性**: 新ドメイン追加時に同じテンプレート構造をコピーするだけ

---

## 3. 新しいディレクトリ構造

```
features/editor/
├── types.ts                                     # ドメイン型定義
├── constants.ts                                 # 共有定数
│
├── app/                                         # ─── エントリポイント
│   └── editor-screen.tsx                        #   ルートエントリ (旧 app.tsx)
│
├── domains/                                     # ─── ドメインモジュール群
│   │
│   ├── timeline/                                # ── タイムライン操作
│   │   ├── components/
│   │   │   ├── timeline.tsx                     #   メインコンテナ
│   │   │   ├── timeline-clip.tsx                #   クリップ描画
│   │   │   ├── timeline-toolbar.tsx             #   ツールバー
│   │   │   ├── timeline-ruler.tsx               #   ルーラー
│   │   │   ├── timeline-markers.tsx             #   マーカー描画
│   │   │   ├── timeline-track-headers.tsx       #   トラックヘッダー
│   │   │   ├── timeline-context-menu.tsx        #   右クリックメニュー
│   │   │   └── add-marker-dialog.tsx            #   マーカー追加ダイアログ
│   │   ├── hooks/
│   │   │   ├── use-timeline-state.ts            #   クリップ/トラック CRUD + undo/redo
│   │   │   ├── use-timeline-drag.ts             #   ドラッグ移動/トリム
│   │   │   ├── use-timeline-selection.ts        #   選択・マーキー
│   │   │   ├── use-timeline-snap.ts             #   スナップ判定
│   │   │   ├── use-timeline-keyboard.ts         #   タイムライン固有キー操作
│   │   │   ├── use-virtualized-clips.ts         #   仮想化スクロール
│   │   │   └── use-blob-url-lifecycle.ts        #   Blob URL 参照カウント + GC
│   │   ├── state/
│   │   │   └── timeline-history.ts              #   diff ベース undo/redo 純粋関数
│   │   ├── utils/
│   │   │   ├── time.ts                          #   秒 ⇔ フレーム変換
│   │   │   └── timeline-scale.ts                #   ピクセル ⇔ 時間変換
│   │   ├── __tests__/
│   │   │   ├── timeline-history.test.ts         #   (旧 use-timeline-state-diff.test.ts)
│   │   │   └── use-timeline-state.test.ts       #   (旧 use-timeline-state-media-url.test.ts)
│   │   └── index.ts                             #   公開 API
│   │
│   ├── workspace/                               # ── コード編集・仮想ファイルシステム
│   │   ├── components/
│   │   │   ├── code-editor.tsx                  #   Monaco エディタ
│   │   │   ├── panel-files.tsx                  #   ファイルツリー
│   │   │   └── panel-packages.tsx               #   パッケージ管理
│   │   ├── hooks/
│   │   │   ├── use-editor-runtime.ts            #   ビルド実行 + Component 取得
│   │   │   ├── use-workspace-remotion-sync.ts   #   コード → タイムライン同期
│   │   │   └── use-workspace-read.ts            #   read-only facade (新規作成)
│   │   ├── state/
│   │   │   ├── workspace-store.ts               #   Zustand ストア (CRUD + hydration)
│   │   │   ├── workspace-lock.ts                #   マルチタブ排他制御
│   │   │   ├── workspace-autosave.ts            #   debounce 自動保存
│   │   │   ├── workspace-template.ts            #   デフォルトテンプレート定義
│   │   │   └── workspace-template-assets.ts     #   テンプレートアセット URL
│   │   ├── services/
│   │   │   ├── workspace-bundler.ts             #   Sucrase トランスパイル + バンドル
│   │   │   ├── workspace-api.ts                 #   リモート保存/読み込み API
│   │   │   ├── workspace-persistence.ts         #   IndexedDB 永続化
│   │   │   ├── cdn-module-loader.ts             #   CDN パッケージ動的ロード
│   │   │   └── allowed-packages.ts              #   NPM 許可リスト
│   │   ├── workers/
│   │   │   └── workspace-build-worker.ts        #   Web Worker (バックグラウンドビルド)
│   │   ├── __tests__/
│   │   │   ├── workspace-store.test.ts
│   │   │   ├── workspace-store-autosave.test.ts
│   │   │   ├── workspace-store-remote-sync.test.ts
│   │   │   ├── workspace-bundler.test.ts
│   │   │   ├── workspace-bundler-integration.test.ts
│   │   │   ├── workspace-persistence.test.ts
│   │   │   └── cdn-module-loader.test.ts
│   │   └── index.ts                             #   公開 API
│   │
│   ├── preview/                                 # ── Remotion プレビュー・レンダリング
│   │   ├── components/
│   │   │   ├── preview-player.tsx               #   Remotion Player ラッパー
│   │   │   └── preview-iframe.tsx               #   iframe フォールバック
│   │   ├── compositions/
│   │   │   ├── main-composition.tsx             #   ルートコンポジション
│   │   │   └── clip-sequence.tsx                #   クリップ描画
│   │   ├── utils/
│   │   │   └── remotion-timeline-parser.ts      #   JSX → タイムラインパーサー
│   │   └── index.ts                             #   公開 API
│   │
│   ├── panels/                                  # ── サイドパネル（メディア・テキスト・設定）
│   │   ├── components/
│   │   │   ├── panel-media.tsx                  #   メディアライブラリ
│   │   │   ├── panel-text.tsx                   #   テキストプリセット・フォント
│   │   │   ├── inspector-panel.tsx              #   クリップインスペクタ
│   │   │   ├── settings-panel.tsx               #   プロジェクト設定
│   │   │   ├── panel-errors.tsx                 #   エラー表示
│   │   │   └── editor-chat.tsx                  #   AI チャット（プレースホルダ）
│   │   ├── primitives/
│   │   │   └── panel-primitives.tsx             #   共有パネル UI プリミティブ
│   │   └── index.ts                             #   公開 API
│   │
│   ├── layout/                                  # ── エディタシェル・レイアウト
│   │   ├── components/
│   │   │   ├── editor.tsx                       #   ルートコンテナ (orchestrator)
│   │   │   ├── header.tsx                       #   ヘッダーバー
│   │   │   ├── sidebar.tsx                      #   サイドバーナビゲーション
│   │   │   ├── sidebar-panel-wrapper.tsx        #   パネルラッパー
│   │   │   └── status-bar.tsx                   #   ステータスバー
│   │   ├── hooks/
│   │   │   ├── use-editor-ui-state.ts           #   UI 状態 (activeView, panel, cinema)
│   │   │   ├── use-editor-resize.ts             #   リサイズドラッグ
│   │   │   ├── use-editor-tab.ts                #   タブ管理
│   │   │   └── use-shortcuts.ts                 #   キーボードショートカット
│   │   ├── context/
│   │   │   └── editor-context.tsx               #   Context Provider
│   │   └── index.ts                             #   公開 API
│   │
│   └── project/                                 # ── プロジェクト・再生制御
│       ├── hooks/
│       │   ├── use-editor-project.ts            #   プロジェクトメタデータ取得/更新
│       │   └── use-editor-playback.ts           #   再生状態 (currentTime, isPlaying)
│       ├── utils/
│       │   └── project-id.ts                    #   プロジェクト ID ユーティリティ
│       └── index.ts                             #   公開 API
│
└── shared/                                      # ─── 横断ユーティリティ（ドメイン非依存）
    ├── components/
    │   ├── error-boundary.tsx                   #   ErrorBoundary
    │   ├── panel-error-boundary.tsx             #   パネル専用 ErrorBoundary
    │   ├── loading-skeleton.tsx                 #   ローディング
    │   ├── media-thumbnail.tsx                  #   サムネイル
    │   ├── shortcuts-modal.tsx                  #   ショートカットモーダル
    │   └── icons.tsx                            #   アイコン集
    ├── hooks/
    │   └── use-debounced-callback.ts            #   debounce フック
    ├── utils/
    │   ├── debounce.ts                          #   debounce 関数
    │   └── editor-logger.ts                     #   構造化ロガー
    └── index.ts                                 #   公開 API
```

---

## 4. ファイル移動マッピング

> パスは全て `frontend/src/features/editor/` からの相対パス。

### app/ (1 ファイル)

| 移動元 | 移動先 | 備考 |
|--------|--------|------|
| `app.tsx` | `app/editor-screen.tsx` | リネーム |

### domains/timeline/ (20 ファイル)

| 移動元 | 移動先 |
|--------|--------|
| `components/timeline.tsx` | `domains/timeline/components/timeline.tsx` |
| `components/timeline-clip.tsx` | `domains/timeline/components/timeline-clip.tsx` |
| `components/timeline-toolbar.tsx` | `domains/timeline/components/timeline-toolbar.tsx` |
| `components/timeline-ruler.tsx` | `domains/timeline/components/timeline-ruler.tsx` |
| `components/timeline-markers.tsx` | `domains/timeline/components/timeline-markers.tsx` |
| `components/timeline-track-headers.tsx` | `domains/timeline/components/timeline-track-headers.tsx` |
| `components/timeline-context-menu.tsx` | `domains/timeline/components/timeline-context-menu.tsx` |
| `components/add-marker-dialog.tsx` | `domains/timeline/components/add-marker-dialog.tsx` |
| `hooks/use-timeline-state.ts` | `domains/timeline/hooks/use-timeline-state.ts` |
| `hooks/use-timeline-drag.ts` | `domains/timeline/hooks/use-timeline-drag.ts` |
| `hooks/use-timeline-selection.ts` | `domains/timeline/hooks/use-timeline-selection.ts` |
| `hooks/use-timeline-snap.ts` | `domains/timeline/hooks/use-timeline-snap.ts` |
| `hooks/use-timeline-keyboard.ts` | `domains/timeline/hooks/use-timeline-keyboard.ts` |
| `hooks/use-virtualized-clips.ts` | `domains/timeline/hooks/use-virtualized-clips.ts` |
| `hooks/use-blob-url-lifecycle.ts` | `domains/timeline/hooks/use-blob-url-lifecycle.ts` |
| `hooks/timeline-history.ts` | `domains/timeline/state/timeline-history.ts` |
| `utils/time.ts` | `domains/timeline/utils/time.ts` |
| `utils/timeline-scale.ts` | `domains/timeline/utils/timeline-scale.ts` |
| `hooks/use-timeline-state-diff.test.ts` | `domains/timeline/__tests__/timeline-history.test.ts` |
| `hooks/use-timeline-state-media-url.test.ts` | `domains/timeline/__tests__/use-timeline-state.test.ts` |

### domains/workspace/ (23 ファイル)

| 移動元 | 移動先 |
|--------|--------|
| `components/code-editor.tsx` | `domains/workspace/components/code-editor.tsx` |
| `components/panel-files.tsx` | `domains/workspace/components/panel-files.tsx` |
| `components/panel-packages.tsx` | `domains/workspace/components/panel-packages.tsx` |
| `hooks/use-editor-runtime.ts` | `domains/workspace/hooks/use-editor-runtime.ts` |
| `hooks/use-workspace-remotion-sync.ts` | `domains/workspace/hooks/use-workspace-remotion-sync.ts` |
| `stores/workspace-store.ts` | `domains/workspace/state/workspace-store.ts` |
| `stores/workspace-lock.ts` | `domains/workspace/state/workspace-lock.ts` |
| `stores/workspace-autosave.ts` | `domains/workspace/state/workspace-autosave.ts` |
| `stores/workspace-template.ts` | `domains/workspace/state/workspace-template.ts` |
| `stores/workspace-template-assets.ts` | `domains/workspace/state/workspace-template-assets.ts` |
| `utils/workspace-bundler.ts` | `domains/workspace/services/workspace-bundler.ts` |
| `utils/workspace-api.ts` | `domains/workspace/services/workspace-api.ts` |
| `utils/workspace-persistence.ts` | `domains/workspace/services/workspace-persistence.ts` |
| `utils/cdn-module-loader.ts` | `domains/workspace/services/cdn-module-loader.ts` |
| `utils/allowed-packages.ts` | `domains/workspace/services/allowed-packages.ts` |
| `workers/workspace-build-worker.ts` | `domains/workspace/workers/workspace-build-worker.ts` |
| `stores/workspace-store.test.ts` | `domains/workspace/__tests__/workspace-store.test.ts` |
| `stores/workspace-store-autosave.test.ts` | `domains/workspace/__tests__/workspace-store-autosave.test.ts` |
| `stores/workspace-store-remote-sync.test.ts` | `domains/workspace/__tests__/workspace-store-remote-sync.test.ts` |
| `utils/workspace-bundler.test.ts` | `domains/workspace/__tests__/workspace-bundler.test.ts` |
| `utils/workspace-bundler-integration.test.ts` | `domains/workspace/__tests__/workspace-bundler-integration.test.ts` |
| `utils/workspace-persistence.test.ts` | `domains/workspace/__tests__/workspace-persistence.test.ts` |
| `utils/cdn-module-loader.test.ts` | `domains/workspace/__tests__/cdn-module-loader.test.ts` |

### domains/preview/ (5 ファイル)

| 移動元 | 移動先 |
|--------|--------|
| `components/preview-player.tsx` | `domains/preview/components/preview-player.tsx` |
| `components/preview-iframe.tsx` | `domains/preview/components/preview-iframe.tsx` |
| `remotion/main-composition.tsx` | `domains/preview/compositions/main-composition.tsx` |
| `remotion/clip-sequence.tsx` | `domains/preview/compositions/clip-sequence.tsx` |
| `utils/remotion-timeline-parser.ts` | `domains/preview/utils/remotion-timeline-parser.ts` |

### domains/panels/ (7 ファイル)

| 移動元 | 移動先 |
|--------|--------|
| `components/panel-media.tsx` | `domains/panels/components/panel-media.tsx` |
| `components/panel-text.tsx` | `domains/panels/components/panel-text.tsx` |
| `components/inspector-panel.tsx` | `domains/panels/components/inspector-panel.tsx` |
| `components/settings-panel.tsx` | `domains/panels/components/settings-panel.tsx` |
| `components/panel-errors.tsx` | `domains/panels/components/panel-errors.tsx` |
| `components/editor-chat.tsx` | `domains/panels/components/editor-chat.tsx` |
| `components/panel-primitives.tsx` | `domains/panels/primitives/panel-primitives.tsx` |

### domains/layout/ (10 ファイル)

| 移動元 | 移動先 |
|--------|--------|
| `components/editor.tsx` | `domains/layout/components/editor.tsx` |
| `components/header.tsx` | `domains/layout/components/header.tsx` |
| `components/sidebar.tsx` | `domains/layout/components/sidebar.tsx` |
| `components/sidebar-panel-wrapper.tsx` | `domains/layout/components/sidebar-panel-wrapper.tsx` |
| `components/status-bar.tsx` | `domains/layout/components/status-bar.tsx` |
| `hooks/use-editor-ui-state.ts` | `domains/layout/hooks/use-editor-ui-state.ts` |
| `hooks/use-editor-resize.ts` | `domains/layout/hooks/use-editor-resize.ts` |
| `hooks/use-editor-tab.ts` | `domains/layout/hooks/use-editor-tab.ts` |
| `hooks/use-shortcuts.ts` | `domains/layout/hooks/use-shortcuts.ts` |
| `context/editor-context.tsx` | `domains/layout/context/editor-context.tsx` |

### domains/project/ (3 ファイル)

| 移動元 | 移動先 |
|--------|--------|
| `hooks/use-editor-project.ts` | `domains/project/hooks/use-editor-project.ts` |
| `hooks/use-editor-playback.ts` | `domains/project/hooks/use-editor-playback.ts` |
| `utils/project-id.ts` | `domains/project/utils/project-id.ts` |

### shared/ (9 ファイル)

| 移動元 | 移動先 |
|--------|--------|
| `components/error-boundary.tsx` | `shared/components/error-boundary.tsx` |
| `components/panel-error-boundary.tsx` | `shared/components/panel-error-boundary.tsx` |
| `components/loading-skeleton.tsx` | `shared/components/loading-skeleton.tsx` |
| `components/media-thumbnail.tsx` | `shared/components/media-thumbnail.tsx` |
| `components/shortcuts-modal.tsx` | `shared/components/shortcuts-modal.tsx` |
| `components/icons.tsx` | `shared/components/icons.tsx` |
| `hooks/use-debounced-callback.ts` | `shared/hooks/use-debounced-callback.ts` |
| `utils/debounce.ts` | `shared/utils/debounce.ts` |
| `utils/editor-logger.ts` | `shared/utils/editor-logger.ts` |

### 削除対象

| パス | 理由 |
|------|------|
| `data/` | 空ディレクトリ |
| `hooks/index.ts` | 旧 barrel export — 各ドメインの index.ts で再構成 |
| `utils/index.ts` | 旧 barrel export — 各ドメインの index.ts で再構成 |
| `context/index.ts` | layout/context/ に統合 |

---

## 5. 依存関係マップ

```
                    types.ts / constants.ts (ルート)
                            ▲
          ┌─────────────────┼─────────────────┐
          │                 │                 │
       shared/         domains/*           app/
          ▲                 │                 │
          │     ┌───────────┼───────────┐     │
          │     ▼           ▼           ▼     │
          │  project/   timeline/   preview/  │
          │     ▲           ▲           ▲     │
          │     │           │           │     │
          │     │      workspace/       │     │
          │     │           ▲           │     │
          │     │           │           │     │
          │     └───────────┤───────────┘     │
          │                 │                 │
          │             panels/               │
          │                 ▲                 │
          │                 │                 │
          └─────────── layout/ ◄──────────────┘
```

### 依存ルール

| ルール | 説明 |
|--------|------|
| `types.ts` / `constants.ts` | 全モジュールから参照可。どこにも依存しない |
| `shared/` | ドメイン非依存。`types.ts` / `constants.ts` のみ参照可 |
| ドメイン → `shared/` | OK（下位層への依存） |
| ドメイン → ドメイン | barrel export (`index.ts`) 経由のみ |
| ドメイン → ドメイン (直接パス) | **禁止** — 循環依存の原因になる |
| `app/` → ドメイン / `shared/` | OK（最上位のオーケストレーター） |

---

## 6. ドメイン境界ルール

### 全ドメイン共通ルール

| # | ルール |
|---|--------|
| 1 | 他ドメインへの参照は **barrel export (`index.ts`) 経由のみ**。内部パスへの直接 import は禁止 |
| 2 | `types.ts` / `constants.ts` / `shared/` は全ドメインから参照可 |
| 3 | ドメインの `index.ts` は「公開 API」を定義する。内部実装の漏出を防ぐゲート |

### ドメイン別ルール

#### timeline/

| 許可 | 禁止 |
|------|------|
| `shared/`, `types.ts`, `constants.ts` を参照 | 他ドメインへの依存なし（完全自己完結） |
| 自ドメイン内は直接パスで import | — |

#### workspace/

| 許可 | 禁止 |
|------|------|
| `shared/`, `types.ts`, `constants.ts` を参照 | `timeline/`, `panels/` への依存 |
| `preview/` の barrel export を参照（パーサー連携） | — |

workspace/ は **read-only facade** を外部ドメイン向けに提供する:

```ts
// workspace/hooks/use-workspace-read.ts (新規)
//
// workspace-store の読み取り専用サブセットを公開する hook。
// panels/ など外部ドメインはこの hook のみ import 可能。
// mutation 関数は一切 export しない。

export function useWorkspaceRead() {
  const files = useWorkspaceStore((s) => s.files);
  const directories = useWorkspaceStore((s) => s.directories);
  const activeFilePath = useWorkspaceStore((s) => s.activeFilePath);
  const hydrationState = useWorkspaceStore((s) => s.hydrationState);
  const getFile = useWorkspaceStore((s) => s.getFile);
  const getFilesByDirectory = useWorkspaceStore((s) => s.getFilesByDirectory);
  return { files, directories, activeFilePath, hydrationState, getFile, getFilesByDirectory };
}
```

#### preview/

| 許可 | 禁止 |
|------|------|
| `shared/`, `types.ts`, `constants.ts` を参照 | `workspace/`, `panels/`, `layout/` への依存 |
| `timeline/` の barrel export を参照（時間変換） | — |

#### panels/ — **consumer ドメイン（read-only + callback）**

panels/ は他ドメインのデータを**表示**する責務を持つ。**書き込みは callback 経由でのみ行う。**

| 許可 | 禁止 |
|------|------|
| `shared/`, `types.ts`, `constants.ts` を参照 | `useWorkspaceStore` の直接 import |
| `workspace/` の **`useWorkspaceRead` のみ** import 可 | workspace store の mutation 呼び出し |
| `layout/` から渡される **callback props** で mutation を実行 | 他ドメインの state/ 直接参照 |

**panels/ の import 許可リスト（workspace から）**:

```ts
// OK — read-only facade のみ
import { useWorkspaceRead } from "../../workspace";

// NG — store 直接参照は禁止
import { useWorkspaceStore } from "../../workspace";
```

**mutation は callback で受け取る**:

```tsx
// panels/components/panel-media.tsx
type Props = {
  media: MediaItem[];
  onAddToTimeline: (item: MediaItem) => void;
  onImportToWorkspace: (file: File) => void;   // workspace 書き込みは layout 経由
  onRemoveMedia: (id: string) => void;
};
```

**リファクタリングが必要なパネル**:

| パネル | 現状の workspace 直接 mutation | callback 化の内容 |
|--------|-------------------------------|------------------|
| `panel-media.tsx` | `createBinaryFile()` でメディアを workspace に配置 | `onImportToWorkspace` callback を layout/ から渡す |
| `panel-text.tsx` | `createBinaryFile()` / `createFile()` でフォントを配置 | `onImportFont` callback を layout/ から渡す |

#### layout/ — **orchestrator ドメイン**

| 許可 | 禁止 |
|------|------|
| 全ドメインの barrel export を参照 | ドメインの内部パスへの直接参照 |
| workspace store の mutation を呼び出し、panels/ に callback として渡す | — |

layout/ は全ドメインを束ねるオーケストレーターとして、以下の責務を持つ:

1. 各ドメインの hook を呼び出し、状態を取得
2. ドメイン間のデータフローを callback として接続
3. panels/ に mutation callback を props として注入

```tsx
// layout/components/editor.tsx — callback 接続の例
const { createBinaryFile } = useWorkspaceStore();

const handleImportToWorkspace = useCallback((file: File) => {
  // workspace mutation はここで実行
  createBinaryFile(`public/media/${file.name}`, dataUrl, file.type);
}, [createBinaryFile]);

<PanelMedia
  media={media}
  onImportToWorkspace={handleImportToWorkspace}
  ...
/>
```

#### project/

| 許可 | 禁止 |
|------|------|
| `shared/`, `types.ts`, `constants.ts` を参照 | 他ドメインへの依存なし |

---

## 7. index.ts (barrel export) 方針


各ドメインは `index.ts` で公開 API を定義する。

```ts
// domains/timeline/index.ts — 例
export { Timeline } from "./components/timeline";
export { useTimelineState } from "./hooks/use-timeline-state";
export type { UseTimelineStateResult } from "./hooks/use-timeline-state";
export { useBlobUrlLifecycle } from "./hooks/use-blob-url-lifecycle";
export { buildTimelineClipsDiff } from "./state/timeline-history";
export type { TimelineClipsDiff } from "./state/timeline-history";
export { timeToFrame, frameToTime } from "./utils/time";
export { pixelToTime, timeToPixel } from "./utils/timeline-scale";
```

```ts
// domains/workspace/index.ts — 例
//
// useWorkspaceStore は layout/ のみが import する想定。
// panels/ など他ドメインは useWorkspaceRead のみ使用可。
export { useWorkspaceStore } from "./state/workspace-store";
export { useWorkspaceRead } from "./hooks/use-workspace-read";  // read-only facade
export { flushPendingWorkspaceSave } from "./state/workspace-autosave";
export { releaseWorkspaceTabLock } from "./state/workspace-lock";
export { useEditorRuntime } from "./hooks/use-editor-runtime";
export { CodeEditor } from "./components/code-editor";
```

### ドメイン間参照の例

```ts
// domains/layout/components/editor.tsx 内
import { Timeline, useTimelineState } from "../../timeline";
import { useWorkspaceStore, flushPendingWorkspaceSave } from "../../workspace";
import { PreviewPlayer } from "../../preview";
import { useEditorPlayback } from "../../project";
```

### ドメイン内部の import

ドメイン内部は直接パスで import する（barrel export を経由しない）:

```ts
// domains/timeline/hooks/use-timeline-state.ts 内
import { buildTimelineClipsDiff } from "../state/timeline-history";
import { timeToFrame } from "../utils/time";
```

---

## 8. 実行手順

### Quality Gate（全 Phase 共通）

各 Phase の完了条件として、以下の 3 ステップを**必ず順に通過**させる。
1 つでも失敗した場合、ステージしない。コミットは全 Phase 完了後にユーザーが行う。

```bash
# 1. Lint — コード品質チェック
pnpm lint

# 2. Test — ユニットテスト全件
pnpm vitest run

# 3. Build — 本番ビルド成功
pnpm build
```

| ステップ | 検出対象 | 失敗時の対応 |
|----------|----------|-------------|
| **lint** | import 順序違反、未使用変数、ESLint ルール違反 | 自動修正 (`pnpm lint --fix`) → 手動修正 → 再実行 |
| **test** | import パス切れ、ロジック破壊、型不整合 | import パス修正 → テスト修正 → 再実行 |
| **build** | dynamic import 解決不能、barrel export 不備、SSR 互換性 | パス修正 → re-export 追加 → 再実行 |

> **Phase 内で lint/test/build が通らない変更をステージしてはならない。**
> 中間状態でも 3 ゲート全通過が前提。コミットタイミングはユーザーが決定する。

---

### Phase 0: 準備

1. ベースライン確認: `pnpm lint && pnpm vitest run && pnpm build`
2. `refactor/editor-restructure` ブランチを切る

### Phase 1: ディレクトリ骨格 + shared/ 移動

**作業内容**: 全ドメインディレクトリを作成し、依存のない `shared/` を先行移動

```
mkdir: app/, domains/timeline/{components,hooks,state,utils,__tests__},
       domains/workspace/{components,hooks,state,services,workers,__tests__},
       domains/preview/{components,compositions,utils},
       domains/panels/{components,primitives},
       domains/layout/{components,hooks,context},
       domains/project/{hooks,utils},
       shared/{components,hooks,utils}
```

移動: `shared/` の 9 ファイル
**Gate**: lint → test → build
`git add` でステージ（コミットはしない）

### Phase 2: domains/project/ 移動

移動: 3 ファイル（依存が最も少ない）
**Gate**: lint → test → build → `git add` でステージ

### Phase 3: domains/timeline/ 移動

移動: 20 ファイル（内部完結度が高い）
**Gate**: lint → test → build → `git add` でステージ

### Phase 4: domains/preview/ 移動

移動: 5 ファイル（timeline に依存するが限定的）
**Gate**: lint → test → build → `git add` でステージ

### Phase 5: domains/workspace/ 移動 + read-only facade 作成

移動: 23 ファイル（state + services + workers を一括）
新規作成: `workspace/hooks/use-workspace-read.ts`（read-only facade）
workspace/index.ts から `useWorkspaceRead` を export に追加
注意: `workspace-build-worker.ts` の `new Worker()` パス更新
**Gate**: lint → test → build → `git add` でステージ

### Phase 6: domains/panels/ 移動 + callback 化

移動: 7 ファイル（timeline/workspace の移動が完了している前提）
リファクタリング:
  - `panel-media.tsx`: `useWorkspaceStore().createBinaryFile()` → `onImportToWorkspace` callback props 化
  - `panel-text.tsx`: `useWorkspaceStore().createBinaryFile()`/`createFile()` → `onImportFont` callback props 化
  - `layout/components/editor.tsx`: 上記 callback を workspace store から取得し panels に注入
  - `useWorkspaceStore` の直接 import を `useWorkspaceRead` に置換
**Gate**: lint → test → build → `git add` でステージ

### Phase 7: domains/layout/ + app/ 移動

移動: 10 + 1 ファイル（全ドメインを import するため最後）
注意: `next/dynamic` の import パス更新
**Gate**: lint → test → build → `git add` でステージ

### Phase 8: クリーンアップ

1. 旧ディレクトリ削除: `components/`, `hooks/`, `stores/`, `utils/`, `remotion/`, `context/`, `data/`, `workers/`
2. 旧 barrel export 削除: `hooks/index.ts`, `utils/index.ts`, `context/index.ts`
3. **Gate**: lint → test → build
4. `git add` でステージ（コミットはしない）
5. ブラウザ動作確認 — エディタの基本操作が動くこと（手動）

---

## 9. import パス更新の戦略

### 影響範囲

移動対象 **78 ファイル** + 新規 barrel export **8 ファイル** = 86 ファイル

### 方針

- **`@/` エイリアス（`src/` ルート）はそのまま維持**。editor 外からの参照に使用
- **editor 内部は相対パスで統一**。`@editor/` のような新エイリアスは追加しない
- **ドメイン間参照は barrel export (`index.ts`) 経由**
- **ドメイン内部は直接パスで import**（循環参照防止）

### 注意すべき特殊パス

| ファイル | 注意点 |
|----------|--------|
| `app/editor-screen.tsx` | `next/dynamic` で layout/editor.tsx を動的 import |
| `workspace/workers/workspace-build-worker.ts` | `new Worker()` コンストラクタのパス |
| `workspace/hooks/use-editor-runtime.ts` | Web Worker インスタンス化のパス |
| `layout/components/editor.tsx` | 全ドメインを import する最大の参照元 |

---

## 10. リスクと対策

| リスク | 対策 |
|--------|------|
| import パスの更新漏れ | Quality Gate (lint → test → build) で即検知。全 Phase で必須 |
| lint ルール違反の混入 | `pnpm lint` を build 前に実行。ESLint が import 順序・未使用変数を検出 |
| 循環依存の発生 | ドメイン間は barrel export 経由。`types.ts` / `constants.ts` はルートに残す |
| dynamic import パスの見落とし | `pnpm build` で Next.js がバンドル解決を検証。Phase 5, 7 で個別確認 |
| テストの import パス | テストファイルも同一 Phase で移動し、`pnpm vitest run` で即検証 |
| 差分の肥大化 | Phase 単位でステージ。各ステージは Gate 通過済み |
| git blame の断絶 | `git mv` を使い、`git log --follow` で追跡可能に保つ |

---

## 11. Before / After 比較

### 「タイムラインにバグがある」場合

**Before**: `components/timeline*.tsx` + `hooks/use-timeline-*.ts` + `hooks/timeline-history.ts` + `utils/time.ts` + `utils/timeline-scale.ts`
→ **4 ディレクトリを横断、17 ファイル**

**After**: `domains/timeline/` のみ
→ **1 ドメイン内の 4 レイヤー、20 ファイル**（テスト含む。探す場所は 1 箇所）

### 「ワークスペースの保存が壊れた」場合

**Before**: `stores/workspace-store.ts` + `stores/workspace-autosave.ts` + `utils/workspace-api.ts` + `utils/workspace-persistence.ts`
→ **2 ディレクトリを横断**

**After**: `domains/workspace/state/` + `domains/workspace/services/`
→ **1 ドメイン内の 2 レイヤー**

### 「新しいパネルを追加したい」場合

**Before**: `components/` に追加（31 ファイルの中に埋もれる）

**After**: `domains/panels/components/` に追加（パネルだけが集まっている場所）

---

## 12. 将来の拡張性

この構造であれば以下の拡張が自然に行える:

| 拡張 | 対応 |
|------|------|
| **AI チャット本実装** | `domains/panels/components/editor-chat.tsx` → `domains/chat/` に昇格 |
| **エフェクトエンジン** | `domains/effects/` を新設（`components/`, `hooks/`, `state/` の雛形をコピー） |
| **コラボレーション** | `domains/collaboration/` を新設 |
| **ドメイン内部の肥大化** | 例: `timeline/state/` 内で `selection-state.ts` を分離 — レイヤー構造が受け皿になる |
| **テスト追加** | ドメイン直下の `__tests__/` に配置 — 探す場所が明確 |

---

## 13. 移動ファイル数サマリ

| ドメイン/領域 | ソース | テスト | 計 | Phase |
|--------------|--------|--------|-----|-------|
| `shared/` | 9 | 0 | 9 | 1 |
| `domains/project/` | 3 | 0 | 3 | 2 |
| `domains/timeline/` | 18 | 2 | 20 | 3 |
| `domains/preview/` | 5 | 0 | 5 | 4 |
| `domains/workspace/` | 16 | 7 | 23 | 5 |
| `domains/panels/` | 7 | 0 | 7 | 6 |
| `domains/layout/` | 10 | 0 | 10 | 7 |
| `app/` | 1 | 0 | 1 | 7 |
| **合計** | **69** | **9** | **78** | — |

新規作成: barrel export `index.ts` × 8 = 8 ファイル
