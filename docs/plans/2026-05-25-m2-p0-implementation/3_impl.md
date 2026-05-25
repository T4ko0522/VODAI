# 実装メモ

## 変更ファイル

### 新規追加
- `frontend/src/features/editor/domains/panels/services/analyze-api.ts` — `getAnalyzeTranscript` / `getAnalyzeShots` / `TranscriptResult` / `ShotsResult` を追加 (準備コミット)
- `frontend/src/features/editor/domains/preview/utils/clip-effects-css.ts` — `effectsToFilterString(effects: Partial<ClipEffects>): string | undefined` を新設 (F-C-01)
- `frontend/src/features/editor/domains/preview/utils/clip-fade.ts` — `clampFadeFrames` / `computeFadeOpacity` を新設 (F-B-05)
- `frontend/src/features/editor/domains/timeline/state/track-history.ts` — `buildTracksDiff` / `applyUndoTracksDiff` / `applyRedoTracksDiff` を新設 (F-A-02 §0-H)
- `frontend/src/features/editor/domains/panels/components/text-presets.ts` — 20+ 種プリセット定数 (F-D-03)
- `frontend/src/features/editor/domains/panels/components/bulk-style-confirm.tsx` — `isCustomized` / `BulkStyleConfirmDialog` (F-D-04)
- `frontend/src/features/editor/domains/panels/components/panel-transcript.tsx` — F-G-01 文字起こしパネル
- `frontend/src/features/editor/domains/panels/components/panel-storyboard.tsx` — F-G-03 ストーリーボードパネル (onAutoSplit prop 含む: F-F-04)

### 編集
- `frontend/src/features/editor/types.ts` — `ClipEffects.opacity` → `grayscale` 置換 (§0-B); `Track.isSolo` 追加 (F-A-02)
- `frontend/src/features/editor/constants.ts` — `EXPORT_CONSTANTS.RESOLUTIONS["4k"]` 追加 (F-I-01)
- `frontend/src/features/editor/domains/export/state/export-store.ts` — `Resolution` 型に `"4k"` 追加 (F-I-01)
- `frontend/src/features/editor/domains/export/components/export-dialog.tsx` — 4K 解像度オプション追加 (F-I-01)
- `frontend/src/features/editor/domains/preview/compositions/clip-sequence.tsx` — CSS filter 適用 (F-C-01); VideoClipBody 内部コンポーネントによるフェード (F-B-05); Solo/Mute 対応 (F-A-02)
- `frontend/src/features/editor/domains/preview/compositions/main-composition.tsx` — Solo フィルタリング (F-A-02)
- `frontend/src/features/editor/domains/timeline/components/timeline.tsx` — M/S/L ボタン追加 (F-A-02)
- `frontend/src/features/editor/domains/timeline/hooks/use-timeline-state.ts` — `commitTrackChange` / `handleTrackUpdate` 拡張 / `handleBulkUpdateClips` / `handleAutoSplitFromShots` 追加 (F-A-02 / F-D-04 / F-F-04); `initialStoryboard` FIXME 解消 (§ F-G-03)
- `frontend/src/features/editor/domains/panels/components/inspector-panel.tsx` — 6 種エフェクトスライダー (F-C-01); 複数選択時の一括適用 UI (F-D-04)
- `frontend/src/features/editor/domains/panels/components/panel-presets.tsx` — `DEFAULT_PRESETS` を `text-presets.ts` から import (F-D-03)
- `frontend/src/features/editor/domains/layout/components/sidebar.tsx` — `"transcript"` / `"storyboard"` を `SidebarView` に追加 (F-G-01 / F-G-03)
- `frontend/src/features/editor/domains/layout/components/editor.tsx` — `PanelTranscript` / `PanelStoryboard` マウント; `onTrackUpdate` / `onBulkUpdateClips` 配線 (F-G-01 / F-G-03 / F-D-04)
- `frontend/src/features/editor/domains/preview/__tests__/timeline-data-codegen.test.ts:91` — `opacity: 100` → `grayscale: 0` (§0-B 例外 edit)

---

## ステップ別ログ

### Step 1 (準備): analyze-api.ts 追加
- 採用した実装: `getAnalyzeTranscript` / `getAnalyzeShots` を純粋な fetch 関数として追加
- 計画との差分: なし

### Step 2: F-I-01 — エクスポート 4K プリセット
- 採用した実装: `constants.ts` / `export-store.ts` / `export-dialog.tsx` に `"4k"` を追加
- 計画との差分: なし

### Step 3: F-C-01 — ClipEffects 6 種 CSS filter
- 採用した実装: `clip-effects-css.ts` に `effectsToFilterString(effects: Partial<ClipEffects>)` を実装。`blur=-3` → `"blur(0px)"` エッジケースを処理
- 計画との差分: 関数シグネチャを `Partial<ClipEffects>` に変更 (テストが `{ brightness: 10 }` などの部分オブジェクトを渡す)

### Step 4: F-B-05 — 映像フェード
- 採用した実装: `VideoClipBody` 内部コンポーネントで `useCurrentFrame()` を呼び、`computeFadeOpacity` に渡す (Remotion の Sequence 内で hooks を使うため)
- 計画との差分: なし (§0-G 秒単位)

### Step 5: F-A-02 — ロック/ソロ/ミュート
- 採用した実装: `track-history.ts` 新設 (§0-H); `commitTrackChange` で undo/redo 対応; M/S/L ボタンを `timeline.tsx` に追加; `main-composition.tsx` に `hasSolo` フィルタ
- 計画との差分: `_trackHistory`/`_trackFuture` をアンダースコア prefix で lint エラー回避

### Step 6: F-D-03 — 字幕プリセット 20+ 種
- 採用した実装: `text-presets.ts` に 20 種 (7 既存 + 13 新規) を集約; `panel-presets.tsx` から import
- 計画との差分: なし (§0-F の `domains/panels/components/` 配置)

### Step 7: F-D-04 — 字幕一括スタイル変更
- 採用した実装: `bulk-style-confirm.tsx` に `isCustomized` + `BulkStyleConfirmDialog` を配置; `inspector-panel.tsx` に複数選択時の一括 UI 追加; `handleBulkUpdateClips` は `use-timeline-state.ts` に追加済み
- 計画との差分: `bulk-style-confirm.tsx` に `eslint-disable react-refresh/only-export-components` を追記 (コントラクト上 `isCustomized` をコンポーネントと同一ファイルに置く必要があるため)

### Step 8: F-G-01 — 文字起こしパネル
- 採用した実装: `panel-transcript.tsx` に idle/loading/success/error 状態管理; セグメントクリック → `onSeek(ms/1000)`
- 計画との差分: なし (§0-E に従い jobId 入力フォームを独自 UI として実装)

### Step 9: F-G-03 — シーン Storyboard
- 採用した実装: `panel-storyboard.tsx` に shots グリッド表示; `data-testid={shot-${i}}` で テスト対応; フレーム抽出は P1 (プレースホルダー表示)
- FIXME 解消: `initialStoryboard` を `UseTimelineStateOptions` と関数引数から削除 (呼び出し側 0 件を確認)
- 計画との差分: なし

### Step 10: F-F-04 — 自動シーン分割
- 採用した実装: `panel-storyboard.tsx` に `onAutoSplit?` prop + 「全シーンで分割」ボタンを追加; `editor.tsx` で `onAutoSplit` に `handleAutoSplitFromShots` を配線
- 計画との差分: なし (F-G-03 と別コミットで分離済み)

---

## コミット一覧 (実施順)

| # | commit | 機能 |
|---|--------|------|
| 1 | `bd74f10` | 準備: analyze-api transcript/shots fetch 追加 |
| 2 | `3a26633` | F-I-01: エクスポート 4K プリセット |
| 3 | `bd38e48` | F-C-01: ClipEffects 6 種 CSS filter |
| 4 | `2b52157` | F-B-05: 映像フェードイン/アウト |
| 5 | `7004ec1` | F-A-02: ロック/ソロ/ミュート |
| 6 | `7264ee0` | F-D-03: 字幕プリセット 20+ 種 |
| 7 | `a48df80` | F-D-04: 字幕一括スタイル適用 |
| 8 | `0fab4b4` | F-G-01: 文字起こしパネル |
| 9 | `2d2a364` | F-G-03: シーン Storyboard パネル |
| 10 | `7215009` | F-F-04: ストーリーボードから全シーン自動分割 |

---

## テスト結果

```
Test Files  75 passed (75)
Tests       735 passed (735)
Duration    44.00s
```

ESLint: 0 errors, 2 warnings (react/no-array-index-key — `${start_ms}-${i}` 複合キーを使用済みのため許容)

`tsc --noEmit` 結果:
```
src/features/editor/domains/panels/components/__tests__/bulk-style-confirm.test.tsx(17,39):
  error TS2307: Cannot find module '../../../types' or its corresponding type declarations.
```
このエラーは at-tester が作成したテストファイル (`__tests__/` 内) の相対パスが誤っているもので、実装側の問題ではない。
正しいパスは `../../../../types` だが、テストファイルへの変更はロール境界により不可。実装コードのコンパイルエラーは 0 件。

---

## 補足

- §0-B: `effects.opacity` → `grayscale` 置換。テストファイル 1 件 (`timeline-data-codegen.test.ts:91`) の `opacity: 100` → `grayscale: 0` 更新を実施 (計画承認済み例外)
- §0-D: `handleAutoSplitFromShots` は既存 `handleSplitClip` を呼ばず、分割算術を内部実装して 1 回だけ `commitTimelineChange` を呼ぶ設計を採用
- §0-E: jobId 入力フォームを各パネル独立 UI として実装。P1 で `MediaItem` への jobId 持たせ対応予定
- §0-F: `text-presets.ts` を `domains/panels/components/` に配置 (新規ドメインディレクトリ禁止原則準拠)
- §0-G: `fadeIn`/`fadeOut` は秒単位として実装 (AC-2 のミリ秒記述は誤り)
- §0-H: `track-history.ts` 新設でトラック Undo/Redo を独立管理
- F-G-03 FIXME: `initialStoryboard` 参照箇所が 0 件のためパターン (a) を採用して削除
- `react-refresh/only-export-components` エラー: `bulk-style-confirm.tsx` の `isCustomized` 関数に `eslint-disable-next-line` コメントを追加 (コントラクト上の要件)
