# 3_doc.md Opus レビュー

## 総評

`3_doc.md` は計画ベース構成案として高い完成度を持つ。`product-design.md` の実構造 (§1.2 主要機能 / §6 編集モデル / 8 LLM TBD) と照合した上で「想定セクションが存在しない」事実を §2.2 冒頭で明示しており、追記量の見積もり (優先度 A 約 1.0% / A+B 約 4.2%) も妥当。`implementation-order.md` のチェックボックス変更箇所 (185〜194 行) と F-B-03 のみ未チェック維持の方針も `0_brief.md` / 実装記録と一致している。PR description テンプレートも除外機能・既知の未対応事項 (F-B-03 / jobId 手入力 / confidence 非表示 / fade 秒単位 / opacity→grayscale) を 4 点漏れなく列挙している。

ただし、PR description テンプレートと `3_impl.md` のコミット記録を突き合わせると、いくつかの軽微な齟齬が見つかった。BLOCKER 級ではないが Phase 5 で実反映する前に修正する MUST を 3 件挙げる。

---

## BLOCKER / MUST / NICE

### [MUST-1] §2.3 PR description: 準備コミット `bd74f10` が「実装機能」表から欠落

- **箇所**: `3_doc.md` §2.3 「実装機能」表 (L126〜L135)
- **問題**: 3_impl.md のコミット一覧には 10 件 (準備 1 + F-x 9件) があり、`bd74f10` (準備: analyze-api transcript/shots fetch 追加) が存在する。しかし PR description テンプレートの「実装機能」表には F-x 9 件しか記載されていないため、PR description だけを読んだレビュアーが `analyze-api.ts` 新設の存在を見落とす可能性がある。
  - `3_impl.md` L81: `| 1 | bd74f10 | 準備: analyze-api transcript/shots fetch 追加 |`
  - F-G-01 / F-G-03 はこの準備コミットの fetch 関数に依存するため、PR description でも触れるべき。
- **推奨**: §2.3 の「実装機能」表の上または下に「## 関連変更」セクションを追加し、`analyze-api.ts` 新設 (F-G-01 / F-G-03 の前提) を 1 行で明記する。例:
  ```markdown
  ## 関連変更 (準備コミット)
  - `frontend/src/features/editor/domains/panels/services/analyze-api.ts` を新設 (F-G-01 / F-G-03 用の fetch 関数 `getAnalyzeTranscript` / `getAnalyzeShots`)
  ```

### [MUST-2] §2.3 PR description「動作確認手順」の F-F-04 説明が `3_impl.md §0-D` と不整合

- **箇所**: `3_doc.md` §2.3 L162「Storyboard パネル → 「自動シーン分割」→ クリップが cut_points_ms で分割 → Undo で元に戻る (F-F-04)」
- **問題**: PR description の表現はおおむね正しいが、`3_impl.md §0-D` には「`handleAutoSplitFromShots` は既存 `handleSplitClip` を呼ばず、分割算術を内部実装して 1 回だけ `commitTimelineChange` を呼ぶ設計を採用」と明記されている。一方、implementation-order.md の元のチェックボックス文言は `F-F-04 — 自動シーン分割 (shots.json で splitClip 連打)`。
  - PR description テンプレート §2.3 L134 の「実装機能」表は「F-F-04 — 自動シーン分割 (`shots.json` の cut_points_ms で splitClip)」と書かれており、「`splitClip` 連打」が依然として想起される表現になっている。
  - 実装方針は「splitClip 連打ではなく単一トランザクションでの分割算術」であり、PR レビュー時に「なぜ単一 Undo に収まるのか」の説明が必要。
- **推奨**: 「実装機能」表の F-F-04 を以下のように更新する:
  ```markdown
  | F-F-04 | 自動シーン分割 (`shots.json` の `cut_points_ms` で単一トランザクション分割、Single Undo) | S |
  ```
  または「動作確認手順」L162 に「(1 回の Undo で元に戻る = Single transaction 設計)」と補足する。

### [MUST-3] §2.3 PR description「Test plan」に `pnpm --dir frontend build` の `tsc --noEmit` テストファイル側エラーへの言及が必要

- **箇所**: `3_doc.md` §2.3 L167〜170 (Test plan)
- **問題**: `3_impl.md` L104〜110 に `tsc --noEmit` 結果として「`bulk-style-confirm.test.tsx` の相対パス誤り (`'../../../types'` should be `'../../../../types'`)」が記録されている。
  - 「実装コードのコンパイルエラーは 0 件」「テストファイルへの変更はロール境界により不可」とあるが、Phase 5 で PR を作成する前に tester がこの 1 行を修正できるはず。
  - Test plan に `[ ] pnpm --dir frontend build` をチェック項目として含めるなら、現状は build が tsc エラーで落ちる可能性がある (frontend のビルドが test ファイルを含むかどうかにより、含まないなら OK)。
- **推奨**: Phase 5 集約前に下記いずれかを行う必要があることを `3_doc.md §3` または §4 リスク欄に追記:
  - (a) tester 再起動でテストファイルの相対パスを修正 → Test plan の build チェック完全 Green を保証
  - (b) build が test ファイルを除外する場合は §5 補足に明記し、PR description の Test plan からは tsc エラーが build と独立であることを示す
  - 現在のテンプレートのままだと「build が通る」と書いてあるが裏取りされていない。

### [NICE-1] §2.2 優先度 B の §6.3 案: `fadeIn` / `fadeOut` の「opacity 制御」記述

- **箇所**: `3_doc.md` §2.2 優先度 B 案 L101「**フェード**: fadeIn / fadeOut (秒単位、Remotion `interpolate` による opacity 制御)」
- **問題**: 内容は正しいが、`3_impl.md §0-G` に従い「AC-2 のミリ秒記述は誤り」「秒単位として実装」を明示すると、将来「ミリ秒ではないのか?」と疑問を持つ読者の不安を払拭できる。
- **推奨**: 優先度 B を実反映する場合、補足として「(秒単位)」と書く現状に加え、「※ AC-2 のミリ秒表記は実装と不整合のため、本実装では秒単位を採用」のような注釈を付与する。ただし Phase 5 では優先度 A のみを採用する方針のため、影響は小さい。

### [NICE-2] §2.3 PR description: gh pr create 用フォーマットでの `## Summary` 簡素化

- **箇所**: `3_doc.md` §2.3 L119〜122 (Summary 部分)
- **問題**: 現在の Summary は「M2/P0 9 機能の実装 (F-B-03 は除外)」のみで、PR を一目で理解する情報量がやや少ない。typical な gh PR description だと 1〜3 bullets で要点を示す。
- **推奨**: Summary を以下に拡張:
  ```markdown
  ## Summary

  - M2/P0 9 機能 (F-C-01 / F-B-05 / F-A-02 / F-D-03 / F-D-04 / F-G-01 / F-G-03 / F-F-04 / F-I-01) の frontend 実装
  - 半実装回収 (`ClipEffects` 6 種描画 / `TimelineClip.fadeIn/Out` 描画 / `_initialStoryboard` FIXME 解消)
  - Worker 解析結果の UI 接続 (transcript.json / shots.json)
  - F-B-03 は P1 (F-B-01 と同時実装) のため本 PR から除外
  ```

### [NICE-3] §3 反映タイミング: BLOCKER 発生時のリトライ経路の明示

- **箇所**: `3_doc.md` §3 反映のタイミング表
- **問題**: 「Phase 3R レビュー後」の行に「BLOCKER があれば §2 の変更案を修正」とあるが、`CLAUDE.md` の Phase 5 ルール (最大 2 回までリトライ) との対応が明示されていない。
- **推奨**: Phase 5 集約時にレビュー結果を確認し、新規 BLOCKER があれば該当 Phase へ最大 2 回までリトライする、という記述を追加。

### [NICE-4] §2.3 PR description: スクリーンショット / 動画 placeholder

- **箇所**: `3_doc.md` §2.3
- **問題**: タスク指示にある「Summary / Test plan / Animation 等の必須要素」のうち、Animation (動作スクリーンショット / GIF / 動画) のための placeholder セクションが存在しない。動画編集機能 PR ではプレビューの動作確認が視覚的に共有できると有用。
- **推奨**: PR description テンプレートの末尾に以下を追加 (空のチェックリストとして):
  ```markdown
  ## Animation / Screenshots

  - [ ] F-C-01 ClipEffects スライダー操作 (GIF または動画)
  - [ ] F-A-02 Solo ON / OFF 切替 (スクリーンショット 2 枚)
  - [ ] F-G-01 文字起こしパネル → ジャンプ (GIF)
  - [ ] F-I-01 4K プリセット選択 (スクリーンショット)
  ```

---

## 判定

- **BLOCKER 0 件** / **MUST 3 件** / **NICE 4 件**
- **Phase 5 集約への可否**: **可** (MUST はすべて PR description / Test plan の文言調整レベルで、構成案の根幹 (`implementation-order.md` 更新方針 / `product-design.md` 追記方針 / コミットタイミング) は妥当。MUST-1 / MUST-2 / MUST-3 を Phase 5 直前に at-doc-writer が反映すれば、PR description として十分通用する品質)。

特に MUST-3 (tsc/build の整合) は、Phase 5 で実際に `pnpm --dir frontend build` を実行した結果に応じて記述を確定すべきで、`3_doc.md` 単体の問題というより Phase 5 集約時の確認事項であることを明記する。
