# Refactor メモ

`frontend/src/` の静的解析結果。未使用要素・eslint-disable・TODO をまとめたもの。

**最終同期**: 2026-03-20

---

## 1. eslint-disable コメント（変更不要）

| ファイル | ルール | 理由 |
|---|---|---|
| `editor/domains/layout/context/editor-context.tsx` | `react-refresh/only-export-components` | Context + hook を同一ファイルでエクスポート |
| `editor/domains/workspace/services/workspace-bundler.ts` | `no-new-func` | `new Function()` でモジュール実行。代替なし |
| `editor/domains/workspace/workers/workspace-build-worker.ts` | `no-new-func` | 同上（Web Worker 版） |
| `editor/domains/workspace/components/code-editor.tsx` | `next/no-img-element` | blob/署名URL のプレビュー。next/image 不適 |
| `editor/domains/workspace/components/panel-source-control.tsx` | `no-alert` | リバート確認ダイアログ。破壊的操作のため意図的 |
| `editor/shared/components/media-thumbnail.tsx` | `next/no-img-element` | blob/署名URL。next/image 不適 |
| `editor/domains/preview/compositions/clip-sequence.test.tsx` | `next/no-img-element` | テスト用 |
| `features/profile/AvatarCropDialog.tsx` | `next/no-img-element` | ReactCrop が ref/naturalWidth を必要 |
| `features/projects/ThumbnailCropDialog.tsx` | `next/no-img-element` | 同上 |
| `hooks/use-mobile.ts` | `react-hooks-extra/no-direct-set-state-in-use-effect` | マウント時1回の初期値設定 |
| `hooks/useURL.ts` | `react-hooks/exhaustive-deps` | パス文字列の意図的な依存省略 |

---

## 2. 未使用パラメータ（FIXME 付き）

### 高優先

| ファイル | 未使用 | 対応案 |
|---|---|---|
| `workspace/components/panel-files.tsx` | `_tracks`, `_mediaMap`, `_selectedClipIds`, `_onSelectClips` | PanelFilesProps から削除。Workspace store 移行で不要になった |
| `preview/components/preview-player.tsx` | `_onPlay`, `_onTogglePlay` | PreviewPlayerProps から削除。editor.tsx の渡し側も削除 |

### 中優先

| ファイル | 未使用 | 対応案 |
|---|---|---|
| `timeline/hooks/use-timeline-keyboard.ts` | `_zoomLevel`, `_isPlaying` | 型定義から削除、呼び出し元の渡しも削除 |
| `timeline/hooks/use-timeline-state.ts` | `_initialStoryboard` | 型定義とパラメータを削除 |
| `timeline/components/timeline-markers.tsx` | `_onMarkerDoubleClick` | props から削除 or 内部実装に統合 |
| `preview/compositions/clip-sequence.tsx` | `track: _track` | ClipSequenceProps から削除 |
| `timeline/components/timeline-context-menu.tsx` | `_tracks` | props から削除 |
| `timeline/components/timeline.tsx` | `_onAddTextClip` | props から削除 |

### 低優先

| ファイル | 未使用 | 対応案 |
|---|---|---|
| `timeline/components/timeline.tsx` L303 | `handleClickOutside(_e)` | 引数未使用だが慣習的。変更不要 |
| `timeline/components/timeline.tsx` L603 | `onKeyDown={(_e) => {}}` | 空ハンドラ。削除可能 |

---

## 3. TODO コメント

| ファイル | 内容 | 対応時期 |
|---|---|---|
| `layout/hooks/use-editor-ui-state.ts` L123 | `// TODO: ここで LLM API を呼び、応答を assistant として追加する` | Phase 8（LLM チャット統合）で解消 |
