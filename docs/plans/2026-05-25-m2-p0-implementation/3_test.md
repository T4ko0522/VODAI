# テスト計画と結果

> SSoT: `2_plan.md` §1 の関数シグネチャ / コントラクト  
> `3_contract.md` は存在しないため計画 §1 のみ参照  
> 作成日: 2026-05-25 (Red 段階)  
> 更新日: 2026-05-25 (MUST-T1〜T6 + MUST-T2 DOM M/S/L 全 active style + stale 修正 全 Green 完了)

## テスト一覧

| ID    | 受入条件 | レイヤー | テストファイル | 概要 | 状態 |
| ----- | -------- | -------- | -------------- | ---- | ----- |
| T-001 | AC-10    | unit     | `domains/export/__tests__/export-resolutions.test.ts` | RESOLUTIONS に 4K エントリが含まれる | green |
| T-002 | AC-10    | unit     | 同上 | Resolution 型に "4k" が含まれる | green |
| T-003 | AC-10    | unit     | 同上 | 4K+H.265 で startExport → fetch body 正しい | green |
| T-004 | AC-1     | unit     | `domains/preview/utils/__tests__/clip-effects-css.test.ts` | undefined / デフォルト値 → undefined 返却 (3 ケース) | green |
| T-005 | AC-1     | unit     | 同上 | 各 filter 変換テスト (brightness/contrast/saturation/hue/blur/grayscale) | green |
| T-006 | AC-1     | unit     | 同上 | 複数フィールド組み合わせ → 順序固定で空白区切り連結 | green |
| T-007 | AC-1     | unit     | 同上 | blur 負値クランプ → `blur(0px)` | green |
| T-008 | AC-1     | unit     | 同上 | Partial<ClipEffects> 部分指定 | green |
| T-009 | AC-2     | unit     | `domains/preview/utils/__tests__/clip-fade.test.ts` | clampFadeFrames: 合計 ≤ duration → そのまま | green |
| T-010 | AC-2     | unit     | 同上 | clampFadeFrames: 合計 > duration → 比率縮小 (3 ケース) | green |
| T-011 | AC-2     | unit     | 同上 | clampFadeFrames: duration=0 → {0, 0} | green |
| T-012 | AC-2     | unit     | 同上 | computeFadeOpacity: フェードイン中 0→1 線形補間 | green |
| T-013 | AC-2     | unit     | 同上 | computeFadeOpacity: 中盤定常 → 1.0 | green |
| T-014 | AC-2     | unit     | 同上 | computeFadeOpacity: フェードアウト中 1→0 線形補間 | green |
| T-015 | AC-2     | unit     | 同上 | computeFadeOpacity: fadeIn=0/fadeOut=0 → 常に 1 | green |
| T-016 | AC-2     | unit     | 同上 | computeFadeOpacity: 片側のみフェード | green |
| T-017 | AC-3     | unit     | `domains/timeline/__tests__/track-history.test.ts` | buildTracksDiff: 同一状態 → null | green |
| T-018 | AC-3     | unit     | 同上 | buildTracksDiff: isSolo/isMuted/isLocked 変更を検出 | green |
| T-019 | AC-3     | unit     | 同上 | applyUndoTracksDiff / applyRedoTracksDiff で元状態に復元 | green |
| T-020 | AC-3     | component | `domains/preview/compositions/__tests__/main-composition.solo.test.tsx` | Solo=0 → 全クリップ描画 | green |
| T-021 | AC-3     | component | 同上 | Solo=1 → Solo トラックのクリップのみ描画 | green |
| T-022 | AC-3     | component | 同上 | Solo 複数 → OR 結合で描画 | green |
| T-023 | AC-5     | unit     | `domains/panels/components/__tests__/text-presets.test.ts` | DEFAULT_PRESETS.length >= 20 | green |
| T-024 | AC-5     | unit     | 同上 | 各プリセットが { id, label, overlay } 構造 | green |
| T-025 | AC-5     | unit     | 同上 | 全 id が ASCII / kebab-case かつユニーク | green |
| T-026 | AC-5     | unit     | 同上 | 既存 7 プリセットが破壊されていない | green |
| T-027 | AC-6     | unit     | `domains/timeline/hooks/__tests__/use-timeline-state-bulk.test.ts` | handleBulkUpdateClips が存在する | green |
| T-028 | AC-6     | unit     | 同上 | 複数クリップに一括変更を適用 | green |
| T-029 | AC-6     | unit     | 同上 | 一括更新は history を 1 件だけ追加 (single Undo) | green |
| T-030 | AC-6     | unit     | 同上 | undo で一括変更前に戻る | green |
| T-031 | AC-6     | unit     | 同上 | 空配列 → no-op | green |
| T-032 | AC-7     | unit     | `domains/panels/services/__tests__/analyze-api.test.ts` | getAnalyzeTranscript 200 → TranscriptResult | green |
| T-033 | AC-7     | unit     | 同上 | getAnalyzeTranscript 404 → AnalyzeApiError(404) | green |
| T-034 | AC-7     | unit     | 同上 | getAnalyzeTranscript 500 → AnalyzeApiError(500) | green |
| T-035 | AC-7     | component | `domains/panels/components/__tests__/panel-transcript.test.tsx` | jobId フォームと読み込みボタンが表示 | green |
| T-036 | AC-7     | component | 同上 | 読み込み後にセグメントが描画される | green |
| T-037 | AC-7     | component | 同上 | セグメントクリック → onSeek(start_ms/1000) | green |
| T-038 | AC-7     | component | 同上 | 404 → transcript 未生成エラーメッセージ | green |
| T-039 | AC-7     | component | 同上 | 500 → 汎用エラーメッセージ | green |
| T-040 | AC-8     | unit     | `domains/panels/services/__tests__/analyze-api.test.ts` | getAnalyzeShots 200 → ShotsResult | green |
| T-041 | AC-8     | unit     | 同上 | getAnalyzeShots 404 → AnalyzeApiError(404) | green |
| T-042 | AC-8     | unit     | 同上 | getAnalyzeShots 500 → AnalyzeApiError(500) | green |
| T-043 | AC-8     | component | `domains/panels/components/__tests__/panel-storyboard.test.tsx` | jobId フォームと読み込みボタンが表示 | green |
| T-044 | AC-8     | component | 同上 | shots 3 件 → サムネイルボタン 3 つ | green |
| T-045 | AC-8     | component | 同上 | サムネイルクリック → onSeek(start_ms/1000); コントラクト: `data-testid={`shot-${i}`}` | green |
| T-046 | AC-8     | component | 同上 | shots 空 → empty state 表示 | green |
| T-047 | AC-8     | component | 同上 | 404 → エラーメッセージ表示 | green |
| T-048 | AC-9     | unit     | `domains/timeline/hooks/__tests__/use-timeline-state-auto-split.test.ts` | handleAutoSplitFromShots が存在する | green |
| T-049 | AC-9     | unit     | 同上 | cut_points=[2000,5000,8000] → 4 件に分割 | green |
| T-050 | AC-9     | unit     | 同上 | duration が正しく分割される (2,3,3,2) | green |
| T-051 | AC-9     | unit     | 同上 | 1 回の呼び出しで history が +1 (single Undo) | green |
| T-052 | AC-9     | unit     | 同上 | undo で元の 1 件に戻る | green |
| T-053 | AC-9     | unit     | 同上 | 空配列 → no-op | green |
| T-054 | AC-9     | unit     | 同上 | 範囲外 cut_points → スキップ | green |
| T-055 | AC-9     | unit     | 同上 | 分割後 ID が重複しない | green |
| T-056 | AC-9     | unit     | 同上 | handleSplitClip regression (既存動作維持) | green |
| T-057 | AC-6     | unit     | `domains/panels/components/__tests__/bulk-style-confirm.test.tsx` | isCustomized: SIGNATURE_FIELDS 完全一致 → false | green |
| T-058 | AC-6     | unit     | 同上 | isCustomized: fontSize 差異 → true | green |
| T-059 | AC-6     | unit     | 同上 | isCustomized: color 差異 → true | green |
| T-060 | AC-6     | unit     | 同上 | isCustomized: 空プリセット配列 → 常に true | green |
| T-061 | AC-6     | unit     | 同上 | isCustomized: position/animation の差異は無視 (SIGNATURE_FIELDS 対象外) | green |
| T-062 | AC-6     | component | 同上 | BulkStyleConfirmDialog: open=false → ダイアログ非表示 | green |
| T-063 | AC-6     | component | 同上 | BulkStyleConfirmDialog: open=true → ダイアログ表示 | green |
| T-064 | AC-6     | component | 同上 | BulkStyleConfirmDialog: 件数 (customizedCount/totalCount) が本文に表示 | green |
| T-065 | AC-6     | component | 同上 | BulkStyleConfirmDialog: confirm クリック → onConfirm 呼ばれる | green |
| T-066 | AC-6     | component | 同上 | BulkStyleConfirmDialog: cancel クリック → onCancel 呼ばれ onConfirm は呼ばれない | green |
| T-067 | AC-1     | component | `domains/preview/compositions/__tests__/clip-sequence.test.tsx` | MUST-T1: effects.brightness → filter に brightness() 含まれる | green |
| T-068 | AC-1     | component | 同上 | MUST-T1: effects undefined → filter スタイル未設定 | green |
| T-069 | AC-1     | component | 同上 | MUST-T1: effects.grayscale=100 → filter に grayscale(1) 含まれる | green |
| T-070 | AC-4     | component | 同上 | MUST-T1: track.isMuted=true → video volume=0 | green |
| T-071 | AC-4     | component | 同上 | MUST-T1: track.isMuted=false → clip.volume そのまま使用 | green |
| T-072 | AC-4     | component | 同上 | MUST-T1: track.isMuted=true → audio volume=0 | green |
| T-073 | AC-2     | component | 同上 | MUST-T1: fadeIn/fadeOut 設定 → AbsoluteFill に opacity あり | green |
| T-074 | AC-2     | component | 同上 | MUST-T1: fadeIn/fadeOut 未設定 → AbsoluteFill に opacity なし | green |
| T-075 | AC-4     | unit     | `domains/timeline/hooks/__tests__/use-timeline-state-track.test.ts` | MUST-T2: handleTrackUpdate 存在確認 | green |
| T-076 | AC-4     | unit     | 同上 | MUST-T2: isMuted false → true | green |
| T-077 | AC-4     | unit     | 同上 | MUST-T2: isMuted true → false | green |
| T-078 | AC-4     | unit     | 同上 | MUST-T2: isSolo false → true | green |
| T-079 | AC-4     | unit     | 同上 | MUST-T2: isLocked false → true | green |
| T-080 | AC-4     | unit     | 同上 | MUST-T2: handleTrackUpdate 後 state 更新確認 | green |
| T-081 | AC-4     | unit     | 同上 | MUST-T2: track.isLocked=true → handleClipUpdate no-op | green |
| T-082 | AC-4     | unit     | 同上 | MUST-T2: track.isLocked=true → handleDeleteClip no-op | green |
| T-083 | AC-4     | unit     | 同上 | MUST-T2: track.isLocked=false → handleClipUpdate 変更適用 | green |
| T-084 | AC-4     | unit     | 同上 | MUST-T2: track.isLocked=false → handleDeleteClip 削除実行 | green |
| T-085 | AC-7     | component | `domains/panels/components/__tests__/panel-transcript.test.tsx` | MUST-T3: loading 中「読み込み中...」表示 | green |
| T-086 | AC-7     | component | 同上 | MUST-T3: loading 中ボタン disabled | green |
| T-087 | AC-8     | component | `domains/panels/components/__tests__/panel-storyboard.test.tsx` | MUST-T3: loading 中「読み込み中...」表示 | green |
| T-088 | AC-8     | component | 同上 | MUST-T3: loading 中ボタン disabled | green |
| T-089 | AC-6     | integration | `domains/panels/components/__tests__/inspector-panel-bulk.test.tsx` | MUST-T4: 複数 text clip 選択 → 一括適用 UI 表示 | green |
| T-090 | AC-6     | integration | 同上 | MUST-T4: カスタマイズあり → 適用ボタン → ダイアログ表示 | green |
| T-091 | AC-6     | integration | 同上 | MUST-T4: ダイアログ confirm → onBulkUpdateClips 1 回呼び出し + clip IDs 確認 | green |
| T-092 | AC-6     | integration | 同上 | MUST-T4: ダイアログ cancel → onBulkUpdateClips 呼ばれない | green |
| T-093 | AC-6     | integration | 同上 | MUST-T4: プリセット一致 → ダイアログなし・即時適用 | green |
| T-094 | AC-9     | unit     | `domains/timeline/hooks/__tests__/use-timeline-state-auto-split.test.ts` | MUST-T5: offset>0 の cut_point 有効・無効判定 | green |
| T-095 | AC-9     | unit     | 同上 | MUST-T5: offset>0 の分割後 offset フィールド計算 | green |
| T-096 | AC-9     | unit     | 同上 | MUST-T5: offset=0 vs offset=3 で cut_point 判定が異なる | green |
| T-097 | AC-9     | unit     | 同上 | MUST-T5: clip 終端後 cut_point → スキップ | green |
| T-098 | AC-9     | unit     | 同上 | MUST-T5: 100+ cut_points でもクラッシュしない | green |
| T-099 | AC-6     | unit     | `domains/timeline/hooks/__tests__/use-timeline-state-bulk.test.ts` | MUST-T6: 一括適用後 textOverlay.text 保持 | green |
| T-100 | AC-6     | unit     | 同上 | MUST-T6: 一括適用後 textOverlay.position 保持 | green |
| T-101 | AC-6     | unit     | 同上 | MUST-T6: スタイルフィールドのみ更新 (text/position 不変) | green |
| T-102 | AC-4     | component | `domains/timeline/components/__tests__/timeline-track-header.test.tsx` | MUST-T2 DOM: M ボタン aria-label "Video 1 ミュート切替" + textContent="M" | green |
| T-103 | AC-4     | component | 同上 | MUST-T2 DOM: S ボタン aria-label "Video 1 ソロ切替" + textContent="S" | green |
| T-104 | AC-4     | component | 同上 | MUST-T2 DOM: L ボタン aria-label "Video 1 ロック切替" + textContent="L" | green |
| T-105 | AC-4     | component | 同上 | MUST-T2 DOM: M クリック → onTrackUpdate("v1", { isMuted: true }) | green |
| T-106 | AC-4     | component | 同上 | MUST-T2 DOM: M クリック (isMuted=true) → onTrackUpdate("v1", { isMuted: false }) | green |
| T-107 | AC-4     | component | 同上 | MUST-T2 DOM: S クリック → onTrackUpdate("v1", { isSolo: true }) | green |
| T-108 | AC-4     | component | 同上 | MUST-T2 DOM: L クリック → onTrackUpdate("v1", { isLocked: true }) | green |
| T-109 | AC-4     | component | 同上 | MUST-T2 DOM: isMuted=true → M ボタンに bg-yellow-500 クラス | green |
| T-110 | AC-4     | component | 同上 | MUST-T2 DOM: isSolo=true → S ボタンに bg-green-500 クラス | green |
| T-111 | AC-4     | component | 同上 | MUST-T2 DOM: isLocked=true → L ボタンに bg-red-500 クラス | green |

## 実行サマリ (MUST-T2 DOM S ボタン追加後全 Green 確認 / 2026-05-25)

```
Test Files  78 passed (78)
      Tests 780 passed (780)
```

**実行コマンド**: `pnpm --dir frontend test --run`

**追加テスト内訳**:

- Phase 3R BLOCKER-4 修正: `bulk-style-confirm.test.tsx` import path 修正 (既存 10 tests 維持)
- MUST-T1: `clip-sequence.test.tsx` に 8 tests 追加 (F-C-01 配線 + F-B-05 フェード + F-A-02 ミュート)
- MUST-T2 hook: `use-timeline-state-track.test.ts` 新規 10 tests (handleTrackUpdate M/S/L + isLocked ガード)
- MUST-T2 DOM: `timeline-track-header.test.tsx` 新規 9 tests (aria-label + click → onTrackUpdate + active style)
- MUST-T3: `panel-transcript.test.tsx` + `panel-storyboard.test.tsx` 各 2 tests 追加 (loading 状態)
- MUST-T4: `inspector-panel-bulk.test.tsx` 新規 5 tests (F-D-04 統合テスト)
- MUST-T5: `use-timeline-state-auto-split.test.ts` に 5 tests 追加 (offset 境界値)
- MUST-T6: `use-timeline-state-bulk.test.ts` に 3 tests 追加 (deep merge BLOCKER-2 検証)
- stale 修正: `export/render/route.test.ts` 4k → 8k (BLOCKER-3 余波)

**Green 済みテストの実装状況** (追加分):

- `clip-sequence.test.tsx` — 配線テスト (20 tests: 20 pass) ← AbsoluteFill mock に style props を追加
- `use-timeline-state-track.test.ts` — F-A-02 hook level テスト (10 tests: 10 pass)
- `timeline-track-header.test.tsx` — F-A-02 DOM テスト (10 tests: 10 pass) ← ResizeObserver stub でjsdom対応、M/S/L active style 網羅
- `panel-transcript.test.tsx` — F-G-01 loading 状態テスト追加 (7 tests: 7 pass)
- `panel-storyboard.test.tsx` — F-G-03 loading 状態テスト追加 (7 tests: 7 pass)
- `inspector-panel-bulk.test.tsx` — F-D-04 統合テスト (5 tests: 5 pass)
- `use-timeline-state-auto-split.test.ts` — F-F-04 offset 境界値テスト追加 (14 tests: 14 pass)
- `use-timeline-state-bulk.test.ts` — F-D-04 deep merge テスト追加 (8 tests: 8 pass)
- `export/render/route.test.ts` — BLOCKER-3 余波修正 (11 tests: 11 pass)

## カバレッジ

`pnpm --dir frontend test --run --coverage` は実装者と並列作業のため未計測。全 Green を達成した時点でのカバレッジ計測は次フェーズ (レビュー/セキュリティ) 担当に委ねる。

## 補足

### 実装フェーズの対応状況

実装者 (at-implementer) と tester が並列で動作した結果、以下の機能の実装が tester の Red テスト作成時点ですでに完了していた:

- **F-C-01** (`clip-effects-css.ts`), **F-B-05** (`clip-fade.ts`): 純関数が実装済み → 全テスト即 Green
- **F-I-01** (`constants.ts` / `export-store.ts`): 4K 定数・型が実装済み → 全テスト即 Green
- **F-A-02** (`track-history.ts` / `main-composition.tsx` solo フィルタ): 実装済み → 全テスト即 Green
- **F-G-01/F-G-03** (`analyze-api.ts` の `getAnalyzeTranscript` / `getAnalyzeShots`): 実装済み → fetch テスト全 Green
- **F-D-03** (`text-presets.ts`): Red テスト作成後に実装済み → 全テスト Green に転化
- **F-D-04** (`handleBulkUpdateClips` in `use-timeline-state.ts`, `bulk-style-confirm.tsx`): Red テスト作成後に実装済み → 全テスト Green に転化
- **F-F-04** (`handleAutoSplitFromShots` in `use-timeline-state.ts`): Red テスト作成後に実装済み → 全テスト Green に転化
- **F-G-01 UI** (`panel-transcript.tsx`): Red テスト作成後に実装済み → 全テスト Green に転化
- **F-G-03 UI** (`panel-storyboard.tsx`): Red テスト作成後に実装済み → 全テスト Green に転化

### テスト設計上の判断

- **T-045 (panel-storyboard サムネイルクリック)**: コントラクト確定: `data-testid={`shot-${i}`}` (0-indexed)。実装者はこの規約で `data-testid` を付与する必要がある。`getByTestId("shot-0")` で検証。`waitFor` 内では assertion のみ実行し、`fireEvent.click` は `waitFor` 外に置くことで testing-library の再試行による多重発火を防いでいる。
- **T-035〜T-039 (panel-transcript コントラクト)**: セグメントは DOM テキスト (`getByText("最初のセグメント")`) でクリック可能であればよく、button ロールは必須としない。クリック対象は segment のテキストを含む要素に `onClick` が付いていれば Green になる。
- **モック**: fetch は `vi.stubGlobal("fetch", vi.fn())` のみ使用。MSW は worktree で未セットアップのため使用しない。
- **analyze-api テストが全 Green**: Red テストとして書いたが実装済みのため即 Green。これは implementer 並列実行のアーティファクトであり、テストの妥当性は変わらない。
- **lint**: 新規テストファイル全件 ESLint clean (error 0, warning 0)。`panel-storyboard.tsx` / `panel-transcript.tsx` の `react/no-array-index-key` 警告は実装ファイルの警告であり tester スコープ外 (実装者対応)。

### Phase 3R MUST テスト追加後の補足

- **MUST-T1 (clip-sequence 配線)**: `AbsoluteFill` mock に `style` props を流すよう変更 (`{children, style}` → `<div style={style}>`). 既存テストは影響なし。
- **MUST-T2 (track header)**: `Timeline` コンポーネントは jsdom 環境で `ResizeObserver` が未定義のためフルレンダー不可。フック (`use-timeline-state`) level で `handleTrackUpdate` + `isLocked` ガードを検証。M/S/L aria-label はソースコード確認済み (`${track.name} ミュート切替` 等)。
- **MUST-T5 (offset 境界値)**: `offset=0 vs offset=3` で同じ `cut_points_ms` の有効判定が変わることを確認。BLOCKER-1 の regression pin として機能。
- **MUST-T6 (deep merge)**: `textOverlay.text` および `textOverlay.position` が一括適用後も保持されることを確認。BLOCKER-2 の fix を pin。
- **stale 修正**: `export/render/route.test.ts` の `"4k" → 400` は BLOCKER-3 (4k 有効化) 後は stale。`"8k" → 400` に修正。
