# Editor コードレビュー指摘事項

`frontend/src/features/editor/` の全ドメインレビュー結果。Critical 6件は修正済み。残りの Important を信頼度順に記載。

**最終同期**: 2026-04-06

---

## 修正済み（Critical）

| # | 問題 | 対応 |
|---|------|------|
| C1 | `handleOverwriteClips` が undo 履歴を記録しない | `commitTimelineChange` に変更 |
| C2 | EditorContext の `useMemo` が無意味 | デッドコード削除（`editor-context.tsx` 全体） |
| C3 | `isSeekingRef` が非同期イベントをガードできない | `seekTo` のみ方式に簡素化 |
| C4 | `handleImportFileWithWorkspaceSync` で blob URL 二重生成 | `onCreated` コールバック経由で再利用 |
| C5 | `KEYBOARD_SHORTCUTS` で `"s"` キー重複 | 未使用の `save` エントリを削除 |
| C6 | `dynamic` + `Suspense` が機能しない | `dynamic` の `loading` オプションに変更 |

---

## 未修正（Important）

### 信頼度 90

| # | ドメイン | 問題 | ファイル |
|---|---------|------|---------|
| 1 | panels | `useMediaWorkspaceSync` で blob URL がリーク。`URL.revokeObjectURL` が呼ばれない | `use-media-workspace-sync.ts:17-18` |
| 2 | panels | アイコンのみボタンに `aria-label` 欠落（複数箇所） | `panel-primitives.tsx`, `panel-audio.tsx`, `panel-favorites.tsx`, `panel-media.tsx`, `panel-text.tsx` |

### 信頼度 88

| # | ドメイン | 問題 | ファイル |
|---|---------|------|---------|
| 3 | timeline | `timeline-clip.tsx` で同一 src の `<video>` 要素が大量生成されパフォーマンス劣化 | `timeline-clip.tsx:217-232` |
| 4 | preview | エクスポートコードのトラック順序が内部プレビューと逆（`orderA - orderB` vs `b.order - a.order`） | `timeline-to-remotion-codegen.ts:40-43` |
| 5 | services | `artifact-storage.ts` がエラーを握りつぶして `null` 返却。`coding.md` 違反 | `artifact-storage.ts:37-54` |

### 信頼度 85

| # | ドメイン | 問題 | ファイル |
|---|---------|------|---------|
| 6 | workspace | `use-workspace-remotion-sync` で Zustand state（`store.files` Map）を直接 mutate | `use-workspace-remotion-sync.ts:36-40` |
| 7 | preview | `preview-iframe.tsx` に `sandbox` 属性が未設定。XSS リスク | `preview-iframe.tsx:122-134` |
| 8 | workspace | `new Function` で任意コード実行。iframe 外で保護なし | `workspace-bundler.ts:626-634` |
| 9 | timeline | ドラッグ操作全体が undo 履歴に記録されない設計 | `use-timeline-state.ts:248+479` |
| 10 | panels | `PanelPresets` で空配列 `[]` が `DEFAULT_PRESETS` にフォールバック | `panel-presets.tsx:130-135` |
| 11 | panels | `panel-media.tsx` のボタン `title` が英語のまま | `panel-media.tsx:152,161` |
| 12 | panels | `settings-panel.tsx` で `onClose` prop が未使用 | `settings-panel.tsx:31-43` |
| 13 | shared | `editor-logger.ts` の `info` レベルが `console.warn` で出力される | `editor-logger.ts:38-40` |
| 14 | shared | `debounce.ts` の `rafThrottle` 内に二重 null チェック | `debounce.ts:35-38` |

### 信頼度 83

| # | ドメイン | 問題 | ファイル |
|---|---------|------|---------|
| 15 | preview | 生成コードのストロークレイヤーに `paintOrder: "stroke fill"` 欠落 | `timeline-data-codegen.ts:280-285` |
| 16 | shared | `artifact-storage.ts` で `putUrl` のオリジン検証なし | `artifact-storage.ts:47-51` |
| 17 | layout | `startTimelineResize` 等が `useCallback` なし（memo 最適化を阻害） | `use-editor-resize.ts:118-131` |

### 信頼度 82

| # | ドメイン | 問題 | ファイル |
|---|---------|------|---------|
| 18 | workspace | `chat-api` の LLM レスポンスに schema validate がない。`coding.md` 違反 | `chat-api.ts:59` |
| 19 | timeline | `undo`/`redo` の diff 取得がクロージャ依存。連打時に競合の余地 | `use-timeline-state.ts:229-244` |
| 20 | preview | ストロークレイヤーの `whiteSpace` が編集UI (`nowrap`) とレンダリング (`pre-wrap`) で不一致 | `preview-overlay.tsx:443` vs `clip-sequence.tsx:57` |
| 21 | layout | チャットメッセージ ID に `Date.now()` 使用。同一 ms で重複リスク | `use-editor-ui-state.ts:143-155` |
| 22 | panels | `inspector-panel.tsx` の strokes/shadows リストで index key 使用。`react-frontend.md` 違反| `inspector-panel.tsx:238,427` |
| 23 | shared | `shortcuts-modal.tsx` の閉じるボタンに `type="button"` / `aria-label` なし | `shortcuts-modal.tsx:207-215` |
| 24 | workspace | マルチタブロックに TOCTOU 競合。クラッシュ後 15 秒間は保存不可 | `workspace-lock.ts:48-63` |
| 25 | types | `MediaItem.status` の `"ready"` と `"complete"` が意味重複 | `types.ts:8` |

### 信頼度 80

| # | ドメイン | 問題 | ファイル |
|---|---------|------|---------|
| 26 | layout | `draftTitle` と `projectTitle` の二重管理。編集中の外部更新で乖離リスク | `header.tsx:83` |
| 27 | workspace | `revertFile` が `remoteSnapshot=null` で無音失敗 | `workspace-diff-store.ts:75-145` |
| 28 | timeline | `resolveTrackOverlaps` で `duration=0` 時に無限ループ | `use-timeline-state.ts:122-139` |
| 29 | workspace | `saveWorkspaceToServer` の並行実行ガードなし | `workspace-store.ts:579-625` |
| 30 | workspace | CDN モジュールローダーのバージョン範囲記号除去が不十分 | `cdn-module-loader.ts:231` |
| 31 | panels | `useGoogleFonts` が毎マウントで `<link>` を重複追加 | `panel-text.tsx:106-116` |
| 32 | shared | `media-thumbnail.tsx` に `displayName` 欠落 | `media-thumbnail.tsx:178` |
| 33 | timeline | `useScrollPosition` の初期 rAF で実際のスクロール位置が上書きされる可能性 | `use-virtualized-clips.ts:92` |
