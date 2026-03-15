# Editor Feature — 実装ガイド

エディタ機能の全実装を含む。
ドメイン駆動で分割され、各ドメインは独立した責務を持つ。

## ディレクトリ構成

```text
editor/
├── app/               # エントリポイント
├── domains/
│   ├── layout/        # レイアウト・UI 制御
│   ├── timeline/      # タイムライン状態管理
│   ├── preview/       # Remotion プレビュー
│   ├── workspace/     # コードエディタ・ビルド
│   ├── panels/        # サイドパネル群
│   └── project/       # プロジェクト管理
├── shared/            # ドメイン横断の共通部品
├── constants.ts       # エディタ全体の定数
└── types.ts           # コアドメイン型
```

## ルート直下ファイル

- `types.ts` — コア型定義
  (`MediaItem`, `TimelineClip`, `Track`,
  `VideoConfig`, `AppState` 等)
- `constants.ts` — エディタ全体の定数
  (`TIMELINE_CONSTANTS`, `EDITOR_COLORS`,
  `KEYBOARD_SHORTCUTS`, `INITIAL_TRACKS` 等)

## app/

エディタ画面のエントリポイント。

- `editor-screen.tsx`
  — `Editor` を `next/dynamic` (SSR 無効) で読み込み、
  Suspense でラップ

## domains/

### layout/ — レイアウト・UI 制御

エディタ画面の骨格（ヘッダー、サイドバー、
パネル配置、リサイズ）とグローバル UI 状態を管理。

**Context & Hooks:**

- `context/editor-context.tsx`
  — `EditorProvider` + `usePlayback()` /
  `useTimeline()` / `useEditorUI()` /
  `useHistory()` フック
- `hooks/use-editor-ui-state.ts`
  — パネル表示、ズーム、シネマモード、
  マーカー、チャット等の UI 状態
- `hooks/use-editor-tab.ts`
  — アクティブタブ管理
  (`"code"` / `"preview"` / `"diff"`)
- `hooks/use-editor-resize.ts`
  — タイムライン・サイドバー・チャットの
  リサイズハンドラ
- `hooks/use-shortcuts.ts`
  — グローバルキーボードショートカット
  （再生、Undo/Redo、カット、削除等）

**Components:**

- `components/editor.tsx`
  — **メインコンポーネント**。
  全サブコンポーネントをオーケストレーション
- `components/header.tsx`
  — プロジェクト名編集、保存、ユーザーメニュー
- `components/sidebar.tsx`
  — アイコンナビゲーション
  (`SIDEBAR_NAV_ITEMS` で定義)
- `components/sidebar-panel-wrapper.tsx`
  — リサイズ可能なサイドパネルラッパー
- `components/status-bar.tsx`
  — 下部ステータスバー
  （再生時間、クリップ数、トラック数、ズーム）

### timeline/ — タイムライン状態管理・操作

クリップ・トラック管理、D&D、選択、
スナップ等のインタラクションを担当。

**State:**

- `state/timeline-history.ts`
  — スナップショットベースの Undo/Redo 差分管理

**Hooks:**

- `hooks/use-timeline-state.ts`
  — **中核フック**。メディア・トラック・クリップ・
  選択・ズームの全操作 (20+ ハンドラ)
- `hooks/use-timeline-drag.ts`
  — クリップ・トラックの D&D
- `hooks/use-timeline-selection.ts`
  — 複数クリップ選択・範囲選択
- `hooks/use-timeline-snap.ts`
  — 再生ヘッド・他クリップへのスナップ
- `hooks/use-timeline-keyboard.ts`
  — タイムライン内キーボード操作
- `hooks/use-blob-url-lifecycle.ts`
  — メディア Blob URL の生成・解放管理
- `hooks/use-virtualized-clips.ts`
  — 大量クリップの仮想スクロール

**Components:**

- `components/timeline.tsx`
  — タイムライン UI コンテナ
- `components/timeline-ruler.tsx`
  — タイムコード付きルーラー
- `components/timeline-clip.tsx`
  — 個別クリップの視覚表現
- `components/timeline-track-headers.tsx`
  — トラックヘッダー（名前、音量、ミュート、ロック）
- `components/timeline-toolbar.tsx`
  — 再生/ズーム/ツール選択コントロール
- `components/timeline-markers.tsx`
  — マーカー/チャプター表示
- `components/timeline-context-menu.tsx`
  — 右クリックコンテキストメニュー
- `components/add-marker-dialog.tsx`
  — マーカー追加ダイアログ

**Utils:**

- `utils/time.ts`
  — `formatDuration()`, `formatTimecode()`
- `utils/timeline-scale.ts`
  — ズームレベル管理

### preview/ — Remotion プレビュー

Remotion Player によるリアルタイムプレビューと
コンポジション描画。

- `compositions/main-composition.tsx`
  — ルートコンポジション。
  tracks/clips/mediaMap を受け取りクリップを描画
- `compositions/clip-sequence.tsx`
  — 個別クリップレンダリング
  (`OffthreadVideo`, `Audio`, `Img`, `TextOverlay`)
- `components/preview-player.tsx`
  — Remotion Player ラッパー
  （ズーム、セーフガイド、シネマモード対応）
- `components/preview-iframe.tsx`
  — IFrame ベースプレビュー
- `utils/remotion-timeline-parser.ts`
  — タイムライン状態 ↔ Remotion コンポジション変換

### workspace/ — コードエディタ・ビルド

ブラウザ内仮想 FS、Monaco エディタ、
ビルドパイプライン、永続化を担当。

**状態管理 (`state/`):**

- `state/workspace-store.ts`
  — **Zustand ストア**。ファイル・ディレクトリ・
  ハイドレーション・リモート同期の中央管理
- `state/workspace-template.ts`
  — デフォルトテンプレートファイル定義
  (package.json, tsconfig.json, src/*, styles/*)
- `state/workspace-template-assets.ts`
  — テンプレート静的アセット URL
- `state/workspace-autosave.ts`
  — デバウンス付きオートセーブ (1000ms)
- `state/workspace-lock.ts`
  — マルチタブ競合防止 (Browser Locks API)
- `state/workspace-diff-store.ts`
  — リモート同期用 diff 追跡
- `state/clean-snapshot.ts`
  — 未保存変更検知用クリーンスナップショット

**サービス (`services/`):**

- `services/workspace-bundler.ts`
  — Sucrase トランスパイル + CDN モジュール解決、
  `staticFile()` オーバーライド
- `services/workspace-persistence.ts`
  — IndexedDB 永続化 (`idb-keyval`)
- `services/workspace-api.ts`
  — サーバー API 通信 (save/load)
- `services/workspace-diff.ts`
  — ファイル変更検出 (added/modified/deleted)
- `services/cdn-module-loader.ts`
  — esm.sh CDN からの動的モジュールロード
  (LRU キャッシュ付き)
- `services/allowed-packages.ts`
  — インストール許可パッケージのホワイトリスト
- `services/line-diff.ts`
  — 統一 diff アルゴリズム

**フック (`hooks/`):**

- `hooks/use-editor-runtime.ts`
  — ビルドプロセス管理
  (トランスパイル・依存インストール・エラー)
- `hooks/use-workspace-read.ts`
  — IndexedDB / API からワークスペース読み込み
- `hooks/use-workspace-remotion-sync.ts`
  — ワークスペース変更 → タイムライン状態への同期
- `hooks/use-gutter-decorations.ts`
  — Monaco ガターデコレーション
  (diff マーカー、診断)

**コンポーネント (`components/`):**

- `components/code-editor.tsx`
  — Monaco Editor ラッパー
  (dynamic import, readOnly 対応, バイナリプレビュー)
- `components/diff-editor.tsx`
  — サイドバイサイド diff エディタ
- `components/panel-files.tsx`
  — ファイルエクスプローラー
  (ツリー構造、D&D、CRUD)
- `components/panel-packages.tsx`
  — パッケージ管理 UI
- `components/panel-source-control.tsx`
  — ソース管理 UI (未保存変更、diff 表示)

**Web Worker (`workers/`):**

- `workers/workspace-build-worker.ts`
  — ビルド前バリデーション (構文/ランタイムチェック)

### panels/ — サイドパネル群

各種サイドパネルの UI コンポーネント。

- `components/panel-media.tsx`
  — メディアライブラリ
  (サムネイルグリッド、タイムライン追加、インポート)
- `components/panel-text.tsx`
  — テキストオーバーレイプリセット/テンプレート
- `components/inspector-panel.tsx`
  — 選択クリップのプロパティインスペクタ
- `components/editor-chat.tsx`
  — LLM チャットインターフェース (TODO)
- `components/panel-errors.tsx`
  — ビルドエラー・警告表示
- `primitives/panel-primitives.tsx`
  — 再利用パネル UI 部品
  (`PanelContainer`, `PanelHeader`,
  `PanelSection` 等)

### project/ — プロジェクト管理・再生制御

プロジェクト ID/タイトル管理と再生状態。

- `hooks/use-editor-project.ts`
  — `useEditorProjectId()`,
  `useEditorProjectTitle()`,
  `useRenameEditorProject()`
- `hooks/use-editor-playback.ts`
  — 再生状態管理
  (currentTime, isPlaying, handleSeek)
- `utils/project-id.ts`
  — プロジェクト ID パース
  (scratch vs. saved 判定)

## shared/ — ドメイン横断の共通部品

- `components/error-boundary.tsx`
  — エラーバウンダリ + `withErrorBoundary()` HOC
- `components/icons.tsx`
  — エディタ固有アイコン集
- `components/media-thumbnail.tsx`
  — メディアサムネイルプレビュー (ホバー再生対応)
- `components/loading-skeleton.tsx`
  — ローディングスケルトン UI
- `components/panel-error-boundary.tsx`
  — パネル専用エラーバウンダリ
- `components/shortcuts-modal.tsx`
  — キーボードショートカットヘルプダイアログ
- `hooks/use-debounced-callback.ts`
  — デバウンス・RAF スロットルコールバック
- `utils/debounce.ts`
  — 汎用 debounce/throttle 関数
- `utils/editor-logger.ts`
  — 構造化ログユーティリティ

## 主要なデータフロー

```text
Editor (layout/editor.tsx)
  ├─ useTimelineState()
  │    → clips, tracks, media の CRUD
  ├─ useEditorRuntime()
  │    → workspace ビルド → userComponent
  ├─ EditorProvider
  │    → Context で子コンポーネントへ配信
  │
  ├─ PreviewPlayer
  │    → Remotion Player + MainComposition
  │   └─ ClipSequence
  │        → OffthreadVideo / Audio / Img
  │
  ├─ Timeline → クリップ操作 UI
  │   └─ useTimelineDrag / Snap / Selection
  │
  ├─ CodeEditor (Monaco)
  │    → workspace-store のファイル編集
  │   └─ workspace-bundler
  │        → Sucrase + CDN → Component 生成
  │
  └─ Panels
       → メディア / テキスト / インスペクタ
```

## 変更時の注意

- `types.ts` の型変更は全ドメインに波及する。
  影響範囲を確認してから変更する
- `workspace-store.ts` の state 変更は永続化
  (`workspace-persistence.ts`) との整合性を確認
- `use-timeline-state.ts` のハンドラ追加時は
  `timeline-history.ts` の Undo/Redo 対応を検討
- トラックは汎用コンテナ
  (`Track.type` は廃止済み)。
  クリップ種別は `MediaItem.type` +
  `clip.textOverlay` で判定
- `TimelineClip.offset` は秒単位、
  Remotion の `startFrom` はフレーム単位
  (`offset * fps`)
