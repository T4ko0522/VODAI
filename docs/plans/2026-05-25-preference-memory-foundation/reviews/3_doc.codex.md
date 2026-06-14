# Doc Review (Codex)

## 要旨
- BLOCKER: 2 / MUST: 8 / NICE: 1 / OK: 3

## Codex output

---

# 観点 A: PR 説明文ドラフトの妥当性

## CXR3D-01: テスト件数と実行結果が計画ベースのまま
- 対象: `3_doc.md` §1「テスト計画サマリ」「品質チェック」「DoD」
- 判定: MUST
- 指摘: PR 説明文では合計 71 件だが、`3_test.md` は 92 件 pass。さらに AC-9 は lint/test/build pass の記載を要求しているが、`3_doc.md` はコマンド例のみで実行結果が未記入。
- 推奨対応: `3_test.md` の 92 件に更新し、Phase 5 の実測結果として `lint / test / build` の pass/fail、実行日時、失敗がある場合は理由を明記する。

## CXR3D-02: lint/build 緑の記述が現状と矛盾
- 対象: `3_doc.md` §1「AC 対応表 AC-5」「品質チェック」
- 判定: **BLOCKER**
- 指摘: `3_impl.md` では `pnpm run lint` が exit code 1、build 結果は最終検証に記載なし。一方 PR ドラフトは「Vitest 全件 + lint / build 緑」と読める。
- 推奨対応: lint/build が緑になるまで修正するか、PR 説明では「未達」「修正待ち」と明記する。DoD 上は lint 緑が必須なので、最終 PR 前には必ず解消が必要。

## CXR3D-03: Server/Client Component 境界の説明が実装メモと不一致
- 対象: `3_doc.md` §1「レビュー観点」、`3_impl.md` 新規作成一覧
- 判定: MUST
- 指摘: `3_doc.md` は `PreferencesList.tsx` を Server Component と説明しているが、`3_impl.md` では `"use client"` と記録されている。
- 推奨対応: 実装に合わせて PR ドラフトを修正する。Accordion の状態管理やイベント都合で client が必要なら、その理由も短く追記する。

## CXR3D-04: PATCH schema の strict 方針が文書間で不一致
- 対象: `3_impl.md` Step 1、`3_test.md` S-05 / P-03、`3_doc.md` §1
- 判定: MUST
- 指摘: `3_impl.md` は `.strict()` を適用せず不要フィールドを無視するとしているが、`3_test.md` は `source` を含むと strict スキーマで拒否と記載している。
- 推奨対応: 実装仕様を一つに決める。AC-1 は「リクエストボディには source を含めない」なので、セキュリティ上は `source` を 400 で拒否する strict 方針の方が説明しやすい。

---

# 観点 B: 設計書微修正案の正確性

## CXR3D-05: §9.1 表を変更しない方針だと GET 仕様が矛盾する
- 対象: `3_doc.md` §2「変更 1」、`preference-design.md` §9.1
- 判定: MUST
- 指摘: 現行表は GET の用途を「カテゴリ別グループ化」としているが、追加注記では flat `Preference[]` とし、カテゴリ別グループ化はクライアント側とする。表を変更しないと同じ節内で矛盾する。
- 推奨対応: 表の GET 用途も「嗜好一覧、effective_weight 計算済み」程度に修正し、カテゴリ別グループ化は注記側へ寄せる。

## CXR3D-06: §10 before/after 引用は提示抜粋と一致
- 対象: `3_doc.md` §2「変更 2」、`preference-design.md` §10
- 判定: OK
- 指摘: before は提示された §10 抜粋と一致しており、追加位置も妥当。
- 推奨対応: 特になし。

## CXR3D-07: §6.3 変更不要判断はこの資料だけでは検証不能
- 対象: `3_doc.md` §2「変更 3」
- 判定: NICE
- 指摘: `preference-design.md` の提示抜粋は §9/§10 のみで、§6.3 原文が含まれていないため「既に記載済み」はこのレビュー資料からは確認できない。
- 推奨対応: §6.3 の該当原文をレビュー資料に含めるか、ファイル行番号を添えて根拠を明示する。

---

# 観点 C: README/移行ガイドの判断

## CXR3D-08: README 追記なし判断は妥当
- 対象: `3_doc.md` §3
- 判定: OK
- 指摘: 既存 README がページカタログを持たず、アプリ内導線は `SettingsSidebar.tsx` で確保するという理由は妥当。
- 推奨対応: 特になし。

## CXR3D-09: migration 00009 既存の根拠が本文内に不足
- 対象: `3_doc.md` §4「移行ガイド」
- 判定: MUST
- 指摘: `preference_profiles` が migration 00009 で既存という主張は重要だが、提示された `3_impl.md` / `3_test.md` には migration ファイル名や確認ログがない。
- 推奨対応: 実在する migration パスを明記する。例: `frontend/supabase/migrations/00009_...sql` など。確認済みなら `1_explore.md` の根拠箇所も添える。

---

# 観点 D: 後続申し送りの正確性

## CXR3D-10: `executor.go:234` の行番号根拠が確認できない
- 対象: `3_doc.md` §5「F-K-02」
- 判定: MUST
- 指摘: `backend/internal/usecase/chat/executor.go:234` は具体的だが、提示資料内では根拠を確認できない。行番号は変更に弱く、未検証なら捏造に見えるリスクがある。
- 推奨対応: 該当行を確認した資料名・コミット・抜粋を添える。未確認なら `backend/internal/usecase/chat/executor.go` のみに落とし、`(要再確認)` を付ける。

## CXR3D-11: 推測ラベルの付与は概ね適切
- 対象: `3_doc.md` §5
- 判定: OK
- 指摘: F-L-01 / F-L-03 / F-L-04 の探索対象には `(推測、要探索)` が付いており、後続パイプラインへの申し送りとして過度に断定していない。
- 推奨対応: 具体パスを断定している F-K-02 だけ根拠補強する。

---

# 観点 E: ドキュメントの内部整合性

## CXR3D-12: `3_contract.md` が PR ドラフトの変更ファイル一覧にない
- 対象: `3_doc.md` §1「含まれる変更」、`3_impl.md` 編集一覧
- 判定: MUST
- 指摘: `3_impl.md` では `docs/plans/.../3_contract.md` が新規/編集として記録されているが、PR 説明文ドラフトの変更ファイル一覧に含まれていない。
- 推奨対応: PR ドラフトに追加するか、PR に含めないならその理由を明記する。

## CXR3D-13: 設計書更新の担当状態が曖昧
- 対象: `3_doc.md` §2、`3_impl.md` Step 7
- 判定: MUST
- 指摘: `3_doc.md` は `docs/design/preference-design.md` 更新を反映先としているが、`3_impl.md` では「at-doc-writer 担当のため本実装では行わない」とある。最終的に適用済みか未適用かが不明。
- 推奨対応: `3_doc.md` を「提案」ではなく「適用済み / 未適用」に分ける。PR 説明では実際に diff に含まれるものだけを「含まれる変更」に記載する。

## CXR3D-14: AC-5 の合格条件と現在状態が混在
- 対象: `0_acceptance.md` AC-5、`3_test.md` AC-5 チェックリスト、`3_impl.md` 最終検証
- 判定: **BLOCKER**
- 指摘: AC-5 は lint/test/build 緑を要求しているが、`3_test.md` は lint/build を Phase 5 確認予定、`3_impl.md` は lint 失敗を記録している。DoD 判定に使う文書としては未達状態。
- 推奨対応: lint/build を実行して緑にする。失敗が残る場合、AC-5 は未充足として扱い、PR 説明・最終判定に pass と書かない。

---

## 補足

- CXR3D-02 と CXR3D-14 は実質同じ問題 (lint/build 未緑) を異なる観点から指摘しており、解消は at-tester のテストファイル修正で連動して解決される。
- CXR3D-04 は `3_impl.md` と `3_test.md` の間の矛盾。実際のコードを確認して一方を正とし、他方を修正する必要がある。
- 要旨の件数は Codex 出力をレビュアーが実数で再カウントした値 (MUST:9→8、OK:2→3 を補正済み)。
- Codex CLI バージョン: 0.130.0 / モデル: gpt-5.5 / reasoning effort: medium
