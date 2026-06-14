# Doc Review (Opus)

レビュー対象: `docs/plans/2026-05-25-preference-memory-foundation/3_doc.md`
レビュー観点: A-F (PR 説明文の妥当性 / 設計書微修正案 / README 移行ガイド / 後続申し送り / 読み手視点 / 正確性)
独立票: Codex 票とは独立してレビューした。

## 要旨

- BLOCKER: 0 / MUST: 4 / NICE: 3
- 全体評価: 構造・観点・スコープ整理は良好。設計書差分スケッチは原文との照合精度が高く Phase 5 でそのまま使える粒度。**ただし `3_impl.md` / `3_test.md` 完成後の差し替え作業 (3_doc.md §補足 L327 で予告したもの) が未消化** であり、PR 説明文ドラフトに「テスト件数の旧計画値」「(計画ベース) タグ」「lint 現状の未反映」が残っている。Phase 5 でメイン Claude が手作業で差し替える前提だが、見落とすと PR 説明文がレビュアーに誤情報を与えるため MUST 扱いとした。
- BLOCKER ゼロ理由: 「動かないサンプルコード」「設計書 diff の原文不一致」「スコープ誤記 (含まれない変更欄の誤り)」「機能 ID の捏造」のいずれも検出されず、Phase 5 で部分修正すれば PR を出せる状態にある。
- 主要 MUST: テスト件数 (71→92) / `(計画ベース)` タグ解消 / lint 未緑状態の明示 / プラン docs (8 ファイル) が PR 含有ファイルリスト未掲載。

## 指摘

### [MUST] OPR3D-01 — テスト件数 71 件は旧計画値、現実は 92 件
- 対象: `3_doc.md` §1 PR 説明文ドラフト「テスト計画サマリ」表 (L97-107)、特に L107 `| 合計 | | 71 件 |` および §補足 L327 `§1 の実装ファイルリストおよびテスト件数は 2_plan.md §3 の計画ベース。3_impl.md 完成後に差し替える`
- 判定理由:
  - `3_test.md` L16 で「**合計: 92 ケース (計画 78 + 境界値補足 14)**」と確定。実行結果も L121-122 で `Test Files 8 passed (8)` / `Tests 92 passed (92)` と緑化済み。
  - `3_doc.md` §1 のテーブルは 71 件で旧計画値のまま。各カテゴリの件数も `3_test.md` の表とずれている (例: `schema.test.ts` 9→12 件、`route.test.ts` 5→6 件、`[id]/route.test.ts` 12→18 件、`types.test.ts` 6→17 件)。
  - §補足 L327 が「`3_impl.md` 完成後に差し替える」と明示しているが、`3_impl.md` / `3_test.md` はすでに完成しており差し替えが行われていない。Phase 5 でメイン Claude が手作業で差し替える前提のままだと、PR 説明文がレビュアーに 71 件と誤情報を渡すリスクがある。
  - これは「ドキュメントが現実を反映していない」最も明確な事例で、本フェーズの主要観点 (正確性) に直撃する。
- 推奨対応 (Phase 5):
  - §1 テスト計画サマリの表全体を `3_test.md` L4-14 の現状件数に差し替える (合計 92 件、各ファイル件数も `3_test.md` の表に合わせる)。
  - §補足 L327 の「`3_impl.md` 完成後に差し替える」注記は、差し替え完了後に削除するか「差し替え済 (2026-05-25)」に改める。

### [MUST] OPR3D-02 — `(計画ベース)` タグおよび「差し替え予告」が未解消
- 対象:
  - `3_doc.md` L25 「`(計画ベース)` タグが付いた箇所は `3_impl.md` 確定後に差し替える」
  - `3_doc.md` L36 PR 説明文内の見出し「## 含まれる変更 (計画ベース)」
  - `3_doc.md` L318-321 「サンプル動作確認」「Phase 5 で `3_impl.md` を確認し、`decay.ts` のシグネチャ例・API curl 例をこのセクションに補記する」
- 判定理由:
  - `3_impl.md` が完成済み (Step 1-7 全完了 + lint/tsc 最終検証結果あり) であるにも関わらず、3_doc.md は「計画ベース」「Phase 5 で補記する」段階のテキストのまま固定化している。
  - PR 説明文の見出しに `(計画ベース)` を残したまま `gh pr create --body` に渡すと、レビュアーに「これは確定情報ではない」と読まれてしまう。レビュアーが PR 説明文だけ読んで判断材料が揃うかという本フェーズの判定基準を満たさない。
  - 「サンプル動作確認」セクションも空のままで、Phase 5 への申し送りが解消されていない (Phase 5 のメイン Claude が `3_impl.md` を再度開いて補記する追加負荷)。
- 推奨対応 (Phase 5):
  - 見出し L36 から `(計画ベース)` を削除し、3_impl.md L5-22 の実装ファイル 16 件 + 編集 2 件 (`SettingsSidebar.tsx` / `3_contract.md`) を最終リストとして固定する。
  - 「サンプル動作確認」セクション L318-321 に `decay.ts` 純関数のシグネチャ (`calculateEffectiveWeight(weight, updatedAt, now?) → number`) と API 利用例 (`GET /api/v1/preferences` レスポンス例 1 件、`PATCH` リクエスト例) を最低限補記する。あるいは「サンプルは設計書 §9.1 / 実装ファイルを参照」として節ごと削除し簡素化してもよい。

### [MUST] OPR3D-03 — lint 現状 (テストファイル 5 件エラー残存) が PR 説明文に反映されていない
- 対象:
  - `3_doc.md` L111-115 PR 説明文の「品質チェック」コードブロック
  - `3_doc.md` L154 DoD `[ ] pnpm --dir frontend lint 緑 (warning 0)`
- 判定理由:
  - `3_impl.md` L120-128 「最終検証結果」で `pnpm run lint → exit code 1`、production code 0 件、tester ファイル 5 件 (`unused-imports/no-unused-vars` × 3 + `style/max-statements-per-line` × 1) の lint エラーが残存と明記されている。
  - 一方 `3_doc.md` L111-115 は ` ```bash` ブロックで `pnpm --dir frontend lint   # warning 0 含む` というコマンドのみを並べており、レビュアーが読むと「実行済みで緑だった」と誤解する書き方になっている。
  - DoD のチェックボックスは未チェックなので Phase 5 で確認する建付けだが、現状を放置したまま PR を出すと AC-5 / AC-9 (テスト実行結果 = lint / test / build pass) が満たせない。
  - これは「PR レビュアーが PR 説明文だけ読んで判断材料が揃うか」という本フェーズの中核判定基準を直撃する。
- 推奨対応 (Phase 5):
  - 選択肢 A (推奨): at-tester に tester ファイルの lint エラー 5 件 (`preferencesRepo.test.ts` の unused vars × 3 / `PreferencesContainer.delete.test.tsx` の max-statements × 1) を修正させ、production code 含めて緑化してから PR 作成する。`3_impl.md` L136-138 でもこれは at-tester 担当領域と申し送り済み。
  - 選択肢 B: 緑化が間に合わない場合、PR 説明文の品質チェックブロックに「lint: production code 緑、tester ファイル 5 件は別 PR 修正予定」と現状を明示する (推奨度低)。
  - いずれにせよ、現状の ` ```bash` コマンド一覧表記 (緑断言とも未実行とも読める) は曖昧で、実行結果を明示する書式 (例: `exit code 0` / `92 passed` / `Compiled successfully`) に改める。

### [MUST] OPR3D-04 — プラン docs 8 ファイルが PR 含有ファイルリスト未掲載
- 対象: `3_doc.md` §1 PR 説明文の「新規ファイル」「編集ファイル」表 (L40-65)
- 判定理由:
  - 現 worktree の git status (untracked):
    - `docs/plans/2026-05-25-preference-memory-foundation/{0_acceptance,0_brief,1_explore,2_plan,3_contract,3_doc,3_impl,3_test}.md`
    - `docs/plans/2026-05-25-preference-memory-foundation/reviews/{2_plan.codex,3_impl.codex,3_test.codex}.md`
  - これら 11 ファイル (本ファイル含めれば 12) は C1-C7 のいずれかのコミットで PR に含まれる。
  - PR 説明文の「新規ファイル」表は実装コードと `accordion.tsx` の 15 件のみ、「編集ファイル」表は `SettingsSidebar.tsx` と `preference-design.md` の 2 件のみ。プラン docs に言及が無く、`3_impl.md` L27 が編集に挙げている `3_contract.md` (新規) すら 3_doc.md の表に載っていない。
  - レビュアーが `git diff` で `docs/plans/2026-05-25-preference-memory-foundation/` 配下の大量ファイル (~ 数千行) を見たとき「これ何 ? PR スコープか ?」と混乱する。
  - `0_acceptance.md` AC-9 は「`abb1731` (chore: 整理) と `25e204a` (下調べ docs) が本 PR に含まれる注記」を要求しているが、「`2026-05-25-preference-memory-foundation/` 配下のチームパイプライン成果物群」の扱いは AC-9 に明示されていない。ただし AC-9 の趣旨「PR 説明文だけ読んで判断材料が揃う」を満たすには、プラン docs 群の説明が必要。
- 推奨対応 (Phase 5):
  - PR 説明文の「新規ファイル」セクションに以下のような注記を追加:
    ```markdown
    ### プランドキュメント (チームパイプライン成果物)

    `docs/plans/2026-05-25-preference-memory-foundation/` 配下 (本 PR のチームパイプライン成果物。
    レビュー対象は実装コード。プラン docs は履歴記録として残置):
    - `0_acceptance.md` / `0_brief.md` / `1_explore.md` / `2_plan.md` / `3_contract.md` /
      `3_doc.md` / `3_impl.md` / `3_test.md` / `reviews/*.md`
    ```
  - 「編集ファイル」表に `3_impl.md` L27 の `3_contract.md` を追加するか、上記プランドキュメント節に統合する。

### [NICE] OPR3D-05 — F-K-02 申し送りの `executor.go:234` 位置が誤り
- 対象: `3_doc.md` L311 「`backend/internal/usecase/chat/executor.go:234` — 現在 `metadata` 書き込みが行われている箇所 (1_explore.md §6 確認済み)」
- 判定理由:
  - `git -C ... grep -n "Metadata"` で確認: `executor.go:234` は `e.log.Error("marshal completed metadata failed", ...)` というエラーログ行。
  - 実際の metadata 書き込み行は `executor.go:287` の `Metadata: metaJSON,` (`Update` 呼び出しの構造体フィールド)。
  - 1_explore.md L197 で同じ誤りで参照されており、3_doc.md が孫引きしている。後続 F-K-02 パイプライン担当者がこの行に飛んだら「ここはログ行で書き込み箇所ではない」と気付くまで時間ロスが発生する。
  - NICE 判定理由: 同セクションには「設計書 §8.2」「`Metadata json.RawMessage` フィールド定義」など他の正確な手掛かりが揃っており、行番号修正で済む軽微な誤り。
- 推奨対応 (Phase 5):
  - L311 を `backend/internal/usecase/chat/executor.go:287` — `Metadata: metaJSON,` の代入箇所 (1_explore.md §6 の行番号は不正確、要再探索) に修正する。
  - もしくは行番号を外して `backend/internal/usecase/chat/executor.go` 内で `Metadata` フィールドを書き込む `Update` 呼び出し と曖昧表現に改める。

### [NICE] OPR3D-06 — F-L-04 申し送りで前提 Phase の状態を確認できる手掛かり不足
- 対象: `3_doc.md` L292-298 F-L-04 申し送り
- 判定理由:
  - 「Phase 8 (会話理解 LLM + システムプロンプト注入、設計書 §6) が完了していることが必須」と前提条件は明示されているが、後続パイプライン担当者が「Phase 8 が完了しているかどうか」をどこで確認すれば良いかの記述がない。
  - 同じく F-K-02 (L302-313) も「Phase 8 完了後」前提だが、確認方法の明示なし。
  - 後続パイプライン担当者がこのドキュメントだけ読んだとき、Phase 8 の現状 (未着手 / 着手中 / 完了) を確認するための入口を持てない。
- 推奨対応 (Phase 5、軽微):
  - 例: 「`docs/implementation/implementation-order.md` の Phase 8 ステータスを確認」など、進捗確認用ファイルへのリンクを 1 行追加するだけで足りる。

### [NICE] OPR3D-07 — F-L-01 / F-L-03 申し送りで `(推測)` を多用しているが探索コストの目安なし
- 対象: `3_doc.md` L274-290 F-L-01 / F-L-03 申し送り
- 判定理由:
  - 「最初に触るファイル」が `frontend/src/features/editor/types.ts (推測、要探索)` 等と「`(推測)`」明示されているのは方針として良い (Phase 1 at-explorer 委譲。原則準拠)。
  - ただし「at-explorer で探索する範囲」(ディレクトリ深さ / 想定行数) の目安が無いため、後続パイプラインの at-explorer がスコープ膨張するリスクがある。
  - 例えば「`frontend/src/features/editor/` 配下の Preset / Sidebar 系コンポーネントのみ。エディタコア (timeline / preview) は対象外」のような境界線を 1 行入れると、後続が楽になる。
  - NICE 判定理由: `(推測)` 明示自体は規約遵守。ここまでの粒度は本 PR スコープ外として議論しても良い。
- 推奨対応 (Phase 5、任意):
  - 各申し送り末尾に「探索対象範囲: ...」「除外範囲: ...」の 1 行追加。

## 補足

### 良かった点

- **§2 設計書 diff スケッチの精度**: §9.1 の before/after L178-198 は設計書 L289-291 と完全一致。§10 制約の before/after L206-217 も設計書 L303-304 と一致。Phase 5 でメイン Claude が Edit ツールに渡せる粒度を満たしている。
- **§2 §6.3 「変更不要」判定の妥当性**: 設計書 L222-225 にすでに `>= 3.0` / `>= 1.5` / `< 1.5` の閾値が記載されており、`3_doc.md` の判断は正しい。
- **§3 README 追記なし / §4 移行ガイド不要の根拠**: ルート `README.md` / `frontend/README.md` の構成、`SettingsSidebar` 経由の発見性、`preference_profiles` テーブル既存などの根拠を具体的に挙げており妥当。
- **AC 対応表 (L67-78)**: AC-1〜9 全件を実装ファイルに紐付け済。`0_acceptance.md` の AC-1〜9 と件数・内容が一致。
- **§1 レビュー観点 (L119-149)**: Server/Client 境界 / owner guard / decay 仕様 / weight UI vs API / SOFT DELETE 404 制御の 5 観点を明示しており、reviewer が見るべき箇所が明確。`.eq("user_id", userId)` 必須の理由 (`supabaseAdmin()` が RLS バイパス) も的確。
- **スコープ記述の整合性**: F-L-01 / F-L-03 / F-L-04 / F-K-02 を非スコープとする記述は `0_brief.md` / `2_plan.md §8` と一致。機能 ID の捏造なし。
- **`abb1731` / `25e204a` の出自注記** (L32): AC-9 要件を充足。

### Codex 票との独立性確認

本レビューは `reviews/3_doc.codex.md` を参照せず独立に作成した。Codex 票が存在する場合は別途突き合わせること。
