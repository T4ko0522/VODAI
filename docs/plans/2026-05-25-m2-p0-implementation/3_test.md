# テスト計画と結果

> SSoT: `2_plan.md` §1 の関数シグネチャ / コントラクト  
> `3_contract.md` は存在しないため計画 §1 のみ参照  
> 作成日: 2026-05-25 (Red 段階)  
> 更新日: 2026-05-25 (全 Green 確認)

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

## 実行サマリ (全 Green 確認 / 2026-05-25)

```
Test Files  75 passed (75)
      Tests 735 passed (735)
```

**実行コマンド**: `pnpm --dir frontend test --run`

**Green 済みテストの実装状況**:

- `clip-effects-css.test.ts` — F-C-01 `effectsToFilterString` (22 tests: 22 pass)
- `clip-fade.test.ts` — F-B-05 `computeFadeOpacity` / `clampFadeFrames` (21 tests: 21 pass)
- `export-resolutions.test.ts` — F-I-01 4K プリセット (6 tests: 6 pass)
- `track-history.test.ts` — F-A-02 track diff (7 tests: 7 pass)
- `main-composition.solo.test.tsx` — F-A-02 solo フィルタ (4 tests: 4 pass)
- `analyze-api.test.ts` — F-G-01/F-G-03 fetch 関数 (10 tests: 10 pass)
- `text-presets.test.ts` — F-D-03 字幕プリセット 20 種以上 (11 tests: 11 pass) ← 実装後 Green に転化
- `use-timeline-state-bulk.test.ts` — F-D-04 handleBulkUpdateClips (5 tests: 5 pass) ← 実装後 Green に転化
- `use-timeline-state-auto-split.test.ts` — F-F-04 handleAutoSplitFromShots (9 tests: 9 pass) ← 実装後 Green に転化
- `bulk-style-confirm.test.tsx` — F-D-04 BulkStyleConfirmDialog / isCustomized (10 tests: 10 pass) ← 実装後 Green に転化
- `panel-transcript.test.tsx` — F-G-01 PanelTranscript コンポーネント (5 tests: 5 pass) ← 実装後 Green に転化
- `panel-storyboard.test.tsx` — F-G-03 PanelStoryboard コンポーネント (5 tests: 5 pass) ← 実装後 Green に転化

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
- **lint**: 新規テストファイル 6 件は全て ESLint clean (`pnpm --dir frontend exec eslint` で確認済み)。`bulk-style-confirm.tsx` 実装ファイルの `react-refresh/only-export-components` エラーは tester スコープ外 (実装者対応)。
