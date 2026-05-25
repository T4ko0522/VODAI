# Doc Review (Codex)

## 実行環境
- model: gpt-5.5
- date: 2026-05-25

## 要旨
- BLOCKER / MUST / NICE はオーケストレーターが集計

## Codex output
差分空は前提どおり BLOCKER にしていません。

[BLOCKER] なし — `3_doc.md` は Phase 3 構成案として成立しており、Phase 5 で実 docs に反映する前提と矛盾しない。

[MUST] 「10 機能」から「9 機能」へのスコープ変更を Phase 5 成果物で明示する必要がある — `0_brief.md:5,11,18,26` と `0_acceptance.md:87,91` は 10 機能 / AC 全達成を前提にしている一方、`3_doc.md:1,12,121,139` は F-B-03 除外の 9 機能としている。履歴保持のため 0 系を編集しない方針自体はよいが、`5_final.md` と PR description で「初期 10 件から F-B-03 を P1 に繰越」と明記しないと整合性が読者依存になる。

[MUST] PR description の Test plan に type check / build の現状を反映する必要がある — `3_doc.md:167-169` は test/lint/build の pass チェックだけだが、`3_impl.md:104-110` では `tsc --noEmit` が tester 作成テストの import path で失敗している。PR に載せるなら「type check は既知のテスト import path 起因で失敗」または Phase 5 で修正済みにする必要がある。

[MUST] F-I-01 の手動確認文言が実 UI と一致していない — `3_doc.md:163` は「4K (3840×2160)」表示確認としているが、実装は `export-dialog.tsx:27` で `4K (UHD)`。手順はそのまま再現できないため、UI 表示は `4K (UHD)`、内部定数/ペイロードは `3840×2160` と分けて書くべき。

[MUST] F-F-04 の PR 表現が実装方式とずれている — `3_doc.md:44,134` は `splitClip` 連打 / `cut_points_ms` で `splitClip` と書くが、`3_impl.md:117` と `use-timeline-state.ts:481-520` では既存 `handleSplitClip` を呼ばず、分割算術を内部実装して 1 回の `commitTimelineChange` にしている。PR description では「cut_points_ms に基づく単一 Undo 分割」と書く方が正確。

[MUST] Transcript / Storyboard の手動確認に jobId 入手前提が不足している — `3_doc.md:158-162` は jobId 入力から始まるが、`3_doc.md:146-147` でも jobId は手入力としており、どこから取得するかが手順にない。`/api/v1/analyze` 実行済みで完了 jobId を用意、または既存解析結果の jobId を入力、という前提を追加すべき。

[MUST] `product-design.md` 優先度 A だけだと M2/P0 9 機能の反映として漏れが残る — `3_doc.md:79` は ClipEffects / Solo / 4K / transcript / storyboard を追加理由に挙げるが、実際の追記案 `3_doc.md:84-86` には 4K エクスポートと字幕プリセット / 一括スタイルが入っていない。Phase 5 で優先度 B をスキップするなら、A の 2 行内に「字幕プリセット・一括スタイル」「4K エクスポートプリセット」を圧縮して入れる方が整合する。

[MUST] AC-9 の「多数シーンでも UI がブロックしない」未対応が既知事項にない — `0_acceptance.md:60` の AC-9 には多数シーン時の UI ブロック回避があるが、`3_test.md:59-67` は通常件数の unit test 中心で、`3_impl.md:117` も同期的な一括分割実装。未対応または未検証として PR description の既知事項に入れるべき。

[NICE] `analyze-api.ts` 準備コミットが PR description の実装機能表から見えにくい — `3_impl.md:6,34,81` で準備コミットとして追加されているが、`3_doc.md:124-135` の表には機能行しかない。F-G-01/F-G-03 の行に「共通 fetcher 追加」を追記するとレビューしやすい。

[NICE] Test plan の「F-C-01〜F-I-01」は範囲表現として曖昧 — `3_doc.md:170`。F-A-02 / F-B-05 も含むため、「上記 9 手順の手動確認」または ID を列挙した方が誤読が少ない。

[NICE] `product-design.md` 追記案の英字表記は既存文体よりやや実装寄り — `product-design.md:18-29` は日本語の機能要約中心だが、`3_doc.md:85-86` は `Mute / Solo / Lock` や `ClipEffects` が強い。設計書向けには「トラック単位のミュート / ソロ / ロック、クリップエフェクト、フェード描画」程度が自然。

[NICE] カバレッジ未計測の扱いを PR description に入れるか判断した方がよい — `3_test.md:105` で coverage 未計測が明記されているが、`3_doc.md:165-170` の Test plan にはない。必須でないなら省略可だが、レビューで聞かれやすい。

BLOCKER 0 件 / MUST 7 件 / NICE 4 件