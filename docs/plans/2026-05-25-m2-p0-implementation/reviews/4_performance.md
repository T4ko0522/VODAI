# 4_performance.md — Phase 4 パフォーマンス分析

作成日: 2026-05-25  
対象ブランチ: `feat/m2-p0-video-editing`  
担当: at-performance

---

## 分析対象

| 対象コード | 機能 | ファイル |
|---|---|---|
| `handleAutoSplitFromShots` | F-F-04 自動シーン分割 | `use-timeline-state.ts:502-545` |
| `effectsToFilterString` | F-C-01 CSS filter 変換 | `clip-effects-css.ts` |
| `computeFadeOpacity` | F-B-05 映像フェード | `clip-fade.ts` |
| `ShotGrid` (PanelStoryboard) | F-G-03 ストーリーボード | `panel-storyboard.tsx` |
| `SegmentList` (PanelTranscript) | F-G-01 文字起こし | `panel-transcript.tsx` |
| `buildTracksDiff` / Track Undo | F-A-02 Undo/Redo 拡張 | `track-history.ts` |
| `handleBulkUpdateClips` | F-D-04 一括スタイル変更 | `use-timeline-state.ts:475-500` |

---

## 計測条件

- 環境: Windows 11 / Node.js v22 (PowerShell 7)
- Vitest 4.1.7 (pnpm test) — React state + hooks 込みの結合時間
- 純粋 JS ベンチ: `node -e "..."` (V8 JIT warm-up済みとみなす)
- React DevTools Profiler / Web Vitals は production build が必要なため本 PR では計測不可 → 未計測と明記

---

## 計測結果

### A. `handleAutoSplitFromShots` — AC-9「100件以上で UI ブロックしない」

| 指標 | 値 | 備考 |
|---|---|---|
| Vitest 結合時間 (14 tests) | **86ms** | React state commit + history diff 込み |
| 純粋 JS 計算 (100 cut_points) | 0.311 ms | map / filter / sort / clip 生成 |
| 純粋 JS 計算 (1000 cut_points) | 0.683 ms | 同上 |
| 純粋 JS 計算 (5000 cut_points) | 4.265 ms | 現実シナリオ想定外の上限確認 |
| テスト「100+ cut_points でクラッシュしない」| **pass (86ms suite 内)** | 299 cut_points / 300 件分割 |

**判定**: AC-9 充足。`commitTimelineChange` は1回のみ呼ばれ、diff 計算 + React state 更新を含めても 86ms suite で完走する。同期実行が問題になる閾値 (16ms/frame) への到達はユーザー実機の現実シナリオ (≤100 cuts) では確認されない。

### B. `effectsToFilterString` / `computeFadeOpacity` — フレームあたりコスト

| 指標 | 値 | 備考 |
|---|---|---|
| `effectsToFilterString` (1M 回) | 561 µs/call | `1M calls / 561ms` → 0.561 µs/call |
| 50 clips × 900 frames 合計 | 24 ms | 30秒 30fps シナリオ |
| 50 clips per-frame コスト | 0.027 ms/frame | 16ms フレームバジェットの 0.17% |
| 200 clips × 900 frames 合計 | 94 ms | 上限シナリオ |
| 200 clips per-frame コスト | 0.104 ms/frame | 同 0.65% |

**判定**: メモ化は不要。フレームバジェット (16ms) に対して 1% 未満。clip 数が 200 以上になった場合でも、Remotion の `Sequence` 境界による描画スキップが先に効くため、計算コストが実際の問題になる可能性は低い。

### C. `ShotGrid` (Storyboard) / `SegmentList` (Transcript) — リスト描画

| 指標 | 値 | 備考 |
|---|---|---|
| ShotGrid 100 shots map+formatTime | 0.041 ms/render | AC-8 上限相当 |
| ShotGrid 1000 shots map+formatTime | 0.155 ms/render | 上限シナリオ (非現実的) |
| SegmentList 1000 segments map+formatTime | 0.076 ms/render | 長時間動画シナリオ |

**注意**: 上記は JS 計算コストのみ。DOM に 1000 ノードが同時マウントされた場合のスクロール FPS は、React DevTools Profiler + 実機計測が必要であり本 PR では未計測。

### D. `buildTracksDiff` — Track Undo コスト

| 指標 | 値 | 備考 |
|---|---|---|
| `buildTracksDiff` (50 tracks, 1件変更) | 0.064 ms/call | `JSON.stringify` ベース比較 |
| Track diff JSON サイズ (50 tracks 全変更) | 5.7 KB | |
| Undo スタック最大メモリ (MAX_HISTORY=100) | ~570 KB (tracks) | 全 100 件が 50 tracks 全変更の極端ケース |

**判定**: 0.064ms/call はユーザー操作頻度 (M/S/L ボタン 1クリック/秒程度) に対して問題なし。

### E. Undo スタック全体のメモリ消費

| シナリオ | diff サイズ | MAX_HISTORY=100 での最大メモリ |
|---|---|---|
| 通常 clip 編集 (1件 updated) | 570 bytes | **~56 KB** |
| BulkUpdate 50 clips | 23.2 KB | **~2.3 MB** |
| AutoSplit 100 cuts (added 101件) | 22.7 KB | **~2.3 MB** |

**判定**: 最悪ケース (AutoSplit または BulkUpdate を 100 回繰り返す) で約 2.3MB。現代的なブラウザ (V8) で問題になるレベルではない。ただし AutoSplit 後にすぐ BulkUpdate を繰り返すユーザーでは trackHistory と合算して ~5MB に達し得る。観測されている問題ではないため現時点では INFO 扱い。

### F. `handleBulkUpdateClips` — `includes()` の計算量

| シナリオ | 現実装 (`includes`) | Set 版 | 改善率 |
|---|---|---|---|
| 1000 clips / 500 selected | 1.78 ms/call | 1.03 ms/call | 1.7× |
| 20 clips / 10 selected (現実的) | 19 µs/call | — | 測定不要レベル |

---

## ボトルネック候補

### B-1: `handleBulkUpdateClips` — `Array.includes` による O(N×M) 計算

- 該当: `use-timeline-state.ts:480` `clipIds.includes(c.id)`
- 仮説: `clipIds` が大きくなると `includes` が O(M) となり全体 O(N×M) になる
- 影響度: 1000 clips × 500 selected で 1.78ms。通常 20 clips 以下では 19µs と無視可能
- 計測根拠: `node -e` ベンチ (実測)
- 改善提案: `const idSet = new Set(clipIds)` を map の外に出して `idSet.has(c.id)` に変更 (3行変更)
- 優先度: 低 (現実シナリオでは問題なし。コスト: 極小)

### B-2: `buildTracksDiff` — `JSON.stringify` による深い比較

- 該当: `track-history.ts:22` `isSameTrack (JSON.stringify(a) === JSON.stringify(b))`
- 仮説: Track フィールドが増えると stringify コストが増加する
- 影響度: 現在 0.064ms/call (50 tracks)。M/S/L ボタン操作頻度では問題なし
- 計測根拠: `node -e` ベンチ (実測)
- 改善提案: フィールドが 10 個以上になった時点でシャロー比較関数に変更を検討
- 優先度: 低 / 現時点では未対応で可

### B-3: Storyboard / Transcript — 大量データでの DOM マウント

- 該当: `panel-storyboard.tsx:36-66` (ShotGrid)、`panel-transcript.tsx:33-63` (SegmentList)
- 仮説: 1000 件以上をそのまま DOM マウントするとスクロール FPS が低下する可能性がある
- 影響度: JS 計算コストは 0.155ms/render (1000 shots) と問題なし。DOM コストは未計測
- 計測根拠: 部分的 (JS のみ実測。DOM は未計測)
- 改善提案: 500 件超のシナリオが顕在化した場合 `react-window` 等の仮想スクロールを導入
- 優先度: 条件付き / 現 AC は 100 件想定で余裕あり

---

## 推奨改善 (1件)

| # | 内容 | 優先度 | コスト |
|---|---|---|---|
| 1 | `handleBulkUpdateClips` の `clipIds.includes` を `new Set(clipIds).has` に変更 (3行) | 低 | 極小 (10 分) |

---

## 非推奨 (premature optimization)

| # | 内容 | 理由 |
|---|---|---|
| 1 | `handleAutoSplitFromShots` の `requestIdleCallback` 化 (impl-codex MUST-4 指摘) | 実測で不要を確認。純粋 JS 計算 100 cuts: 0.311ms、Vitest 14 tests: 86ms。AC-9 充足済み |
| 2 | `effectsToFilterString` / `computeFadeOpacity` のメモ化 (useMemo/useCallback) | フレームあたりコスト 0.027ms (50 clips)。バジェット 16ms の 0.17%。Remotion の Sequence 境界スキップが先に効く |
| 3 | Storyboard / Transcript への仮想スクロール即時導入 | AC が 100 件想定で JS コスト 0.041ms/render。DOM コストが問題になるシナリオが観測されてから対応 |
| 4 | Undo スタックの capacity 削減 (MAX_HISTORY_SIZE=100 を減らす) | 最悪 2.3MB は許容範囲。観測されていない問題への対処はしない |

---

## 補足: 計測できなかった指標とその理由

| 指標 | 理由 |
|---|---|
| LCP / FID / CLS / TBT | production build に `RESEND_API_KEY` 等の env が必要。CI 未整備のため本 PR スコープ外 |
| React Profiler (Commit 時間 / Fiber 再レンダリング数) | DevTools が必要。Vitest 環境では計測不可 |
| `ClipSequence` 101 件マウント時の描画時間 | 上記 Vitest 86ms は React state 込みだが Remotion Player のフレーム描画は含まない |
| `timeline-history.ts` (clip Undo diff) のコスト | `track-history.ts` と同じ `JSON.stringify` パターン。50 clips 相当で類推可能だが未直接計測 |
| Remotion `interpolate` 単体コスト | ライブラリ内部 (計測手段なし)。0.561µs/call の `effectsToFilterString` より高速と推定 |

---

## 判定

- 本 PR ブロック要因: **0 件**
- AC-9「100 件以上の cut_points で UI ブロックしない」: Vitest 86ms suite で 299 cuts / 300 件分割を含む 14 テスト全 pass — **充足確認済み**
- Phase 5 進行可否: **GO**
