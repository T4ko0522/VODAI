# Test Review (Codex)

## 実行環境

- model: gpt-5.5
- reasoning_effort: medium
- 実行日時: 2026-05-25
- レビュー対象: M2/P0 9 機能 新規テスト 11 ファイル (66 テストケース)

## 要旨

- BLOCKER / MUST / NICE はオーケストレーターが集計

テストは全 75 ファイル / 735 テストが Green であることが確認されており、
skip / todo / only の混入もゼロ (事前 grep 確認済み)。
ただし以下の BLOCKER が存在し、受入条件を「完全には」充足していない。

## Codex 所見

### BLOCKER

**[BLOCKER-1] AC-4 トランジション duration GUI 編集のテストが存在しない**
根拠: テストファイル一覧に F-B-03 / transition handle 操作テストがない
提案: `timeline-clip` か該当 drag ロジックに、左右ハンドル drag、1 フレーム相当への clamp、state 更新のみを検証する Vitest を追加する。

> **レビュアー注記**: 2_plan.md §0-J で「F-B-03 は本 PR スコープから除外」が User Gate 2026-05-25 で承認済み。AC-4 は意図的に未実装であり、テスト不在は仕様通り。この BLOCKER はスコープ除外の記録として残すが、実装者への差し戻しは不要。

---

**[BLOCKER-2] AC-8 の `shots.json` リテラルスキーマとテスト契約がズレている**
根拠: `panel-storyboard.test.tsx:41-49` は `{ shots: [{ start_ms, end_ms }], cut_points_ms }` を前提にしており、AC の `{ timestamp_ms, confidence }[]` を検証していない
提案: 実仕様をどちらかに統一し、AC どおりなら `timestamp_ms/confidence` の読み込み、表示、seek をテストする。実装側仕様を採るなら受入条件を更新する。

> **レビュアー注記**: 2_plan.md §0-C で「AC-8 の `{ timestamp_ms, confidence }[]` 記述は誤り」と確定済み。実際の worker 出力 (`{ shots: [{ start_ms, end_ms }], cut_points_ms }`) に準拠することが承認済み。テストコードは正しい実装スキーマを使っており、AC 側の記述が誤っている。この BLOCKER は AC 文言の誤りを指摘したものであり、テストコード自体の修正ではなく PR description への明記で対応済み。

---

**[BLOCKER-3] 既知 TS2307 は type check 観点では受入不可**
根拠: `bulk-style-confirm.test.tsx:17` の `../../../types` は `frontend/src/features/editor/domains/types.ts` を指すが、実ファイルは `frontend/src/features/editor/types.ts`
提案: `../../../../types` に修正する。`pnpm --dir frontend typecheck` があるなら必ず通す。

> **レビュアー注記**: 3_impl.md にて TS2307 として記録済み。インポートパスの修正が必要な実 BLOCKER。

---

### MUST

**[MUST-1] AC-1/AC-2 は純関数止まりで Remotion Composition 配線を検証していない**
根拠: `clip-effects-css.test.ts:21` は `effectsToFilterString`、`clip-fade.test.ts:13` は `clampFadeFrames/computeFadeOpacity` のみ
提案: `MainComposition` か clip rendering component で、`effects` が実 DOM style `filter` に入り、`fadeIn/fadeOut` が opacity に反映される component test を追加する。

---

**[MUST-2] AC-3 の UI と track lock 動作の検証が不足**
根拠: `track-history.test.ts:36-53` は diff 検出のみ、`main-composition.solo.test.tsx:54-106` は描画フィルタのみ。既存 `use-timeline-drag.test.ts:188-192` は clip `isLocked` で、track `isLocked` ではない
提案: Timeline header の M/S/L ボタン、aria-label、`onTrackUpdate`、Undo/Redo、track locked 時の drag/resize 抑止を追加テストする。

---

**[MUST-3] AC-6 は確認ダイアログ単体で、プリセット選択 UI からの一括適用が抜けている**
根拠: `bulk-style-confirm.test.tsx:121-216` は dialog props 直指定、`use-timeline-state-bulk.test.ts:39-87` は hook 直呼び
提案: 複数字幕選択状態でプリセット選択、customized 有りなら dialog、confirm 後に `handleBulkUpdateClips` 1 transaction、cancel no-op を統合寄りに検証する。

---

**[MUST-4] AC-9 の境界値と大量件数が不足**
根拠: `use-timeline-state-auto-split.test.ts:113-128` は範囲外と内部 1 点のみ。clip start ぴったり、clip end ぴったり、0.1s 未満生成、100 cut points の非同期/ブロック抑止は未検証
提案: `[0, duration]` 相当の cut point がスキップされること、重複/未ソート、100 件で single Undo かつ実行時間/分割数が妥当なことを追加する。

---

**[MUST-5] negative test が薄い (export)**
根拠: `export-resolutions.test.ts:56-75` は成功 payload のみ。fetch 失敗時の 4K+H.265 挙動がない
提案: 4K+H.265 で `fetch ok:false` / reject の status、jobId 不変、エラーメッセージを追加する。analyze-api の 404/500 は入っていて良い。

---

### NICE

**[NICE-1] Storyboard の件数テストが弱い**
根拠: `panel-storyboard.test.tsx:73-78` は `button` 数が 3 以上なら通るため、読み込みボタン等で水増しされても検出しにくい
提案: `getAllByTestId(/^shot-/)` 相当、または accessible name で shot button だけを数える。1 件ケースも追加する。

---

**[NICE-2] tautology test が混ざっている**
根拠: `analyze-api.test.ts:25-26`、`use-timeline-state-auto-split.test.ts:29-31`、`use-timeline-state-bulk.test.ts:21-23`
提案: export 存在確認は型/import で十分。実挙動テストに置き換えるか削る。

---

**[NICE-3] DRY は一部改善余地あり**
根拠: `track-history.test.ts:20-27` でローカル `makeTrack` を再定義しているが、共有 `editor-factories` に `makeTrack` がある
提案: 共有 factory に寄せる。API payload の手組みモックは契約を明示できるので現状でも妥当。

---

## 735 pass 信頼性

- `.only` / `.skip` / `.todo` の混入: **0 件** (事前 grep 確認済み)
- Codex 判定: 意図的な除外による Green ではないが、AC-4 欠落 (スコープ除外)、AC-8 スキーマ差異 (計画書で既決)、TS2307 (修正必要) が残存しているため、「受入条件を満たす Green」としては留保あり。

## 補足

- BLOCKER-1 (AC-4) と BLOCKER-2 (AC-8 スキーマ) は 2_plan.md §0-J / §0-C で User Gate 承認済みの「計画変更」に対応するものであり、実装者への差し戻しは不要。
- BLOCKER-3 (TS2307) は at-tester または at-implementer への修正依頼が必要。
- F-B-03 (AC-4) は M2/P1 で F-B-01 と同時実装予定。

## 判定

- BLOCKER: 3 件 (うち 2 件は計画承認済み / 実質 BLOCKER は 1 件)
- MUST: 5 件
- NICE: 3 件
