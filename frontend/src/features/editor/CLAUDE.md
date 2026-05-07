# Editor Feature — 実装ガイド

エディタ機能の全実装を含む。ドメイン駆動で分割され、各ドメインは独立した責務を持つ。

## ディレクトリ構成

```text
editor/
├── app/               # エントリポイント（dynamic import + Suspense）
├── domains/
│   ├── layout/        # レイアウト・UI 制御（Context, ヘッダー, サイドバー, リサイズ, ショートカット）
│   ├── timeline/      # タイムライン状態管理（クリップ/トラック CRUD, D&D, 選択, スナップ, Undo/Redo）
│   ├── preview/       # Remotion プレビュー（Player, MainComposition, ClipSequence）
│   ├── workspace/     # コードエディタ・ビルド（Monaco, Sucrase バンドル, API 永続化）
│   ├── panels/        # サイドパネル群（メディア, テキスト, インスペクタ, チャット, エラー）
│   └── project/       # プロジェクト管理（ID/タイトル, 再生状態）
├── services/          # artifact-storage（メディア MinIO アップロード）
├── shared/            # ドメイン横断の共通部品（ErrorBoundary, アイコン, サムネイル, debounce）
├── constants.ts       # エディタ全体の定数
└── types.ts           # コアドメイン型（MediaItem, TimelineClip, Track, VideoConfig）
```

## 主要なデータフロー

```text
Editor (layout/editor.tsx)
  ├─ useTimelineState()     → clips, tracks, media の CRUD
  ├─ useEditorRuntime()     → workspace ビルド → userComponent
  ├─ EditorProvider         → Context で子コンポーネントへ配信
  │
  ├─ PreviewPlayer → Remotion Player + MainComposition → ClipSequence
  ├─ Timeline      → クリップ操作 UI（D&D / Snap / Selection）
  ├─ CodeEditor    → workspace-store → workspace-bundler → Component 生成
  └─ Panels        → メディア / テキスト / インスペクタ / チャット
```

## 変更時の注意

- `types.ts` の型変更は全ドメインに波及する。影響範囲を確認してから変更する
- `workspace-store.ts` の state 変更は API 永続化（`saveWorkspaceToServer` / `workspace-api.ts`）との整合性を確認
- `use-timeline-state.ts` のハンドラ追加時は `timeline-history.ts` の Undo/Redo 対応を検討
- トラックは汎用コンテナ（`Track.type` は廃止済み）。クリップ種別は `MediaItem.type` + `clip.textOverlay` で判定
- `TimelineClip.offset` は秒単位、Remotion の `startFrom` はフレーム単位（`offset * fps`）
