# Plan Review (Codex)

## 要旨

- **BLOCKER**: 1 件 / **MUST**: 9 件 / **NICE**: 7 件
- 主要な懸念:
  - AC-6 の repo パス記述 (`features/preferences/data/preferences-repo.ts`) が計画書の決定 (`app/api/v1/preferences/data/preferencesRepo.ts`) と矛盾したまま (CXR2P-01)
  - テスト計画の粒度不足 — AC-5 の一括削除 / PATCH 失敗 rollback / DELETE 失敗後の refetch / 他人レコード 404 / Zod 400 が個別のテストケースとして見えない (CXR2P-08: BLOCKER)
  - `supabaseAdmin()` + `.eq("user_id", userId)` の二重防御で owner guard 付け忘れ時の漏洩リスクと、その repo 層での検証方針が不明確 (CXR2P-13)
  - `updated_at` (Postgres `timestamptz`) を JS `Date` で比較する際の TZ / ISO 8601 パース仕様が `decay.ts` の仕様として不明確 (CXR2P-14)
  - 一括削除の rollback / 部分失敗時の挙動が計画書に記載なし (CXR2P-16)

---

## Codex 所見

以下は `codex exec --model gpt-5.5 -c model_reasoning_effort="medium"` の生出力です。

---

以下、計画書 `2_plan.md` のレビューです。

### A. 設計書 (preference-design.md) との整合性

**CXR2P-01**
- 対象: §2 P-01 / §3 `app/api/v1/preferences/data/preferencesRepo.ts`
- 判定: **MUST**
- 指摘内容: `data/` 配置自体は `rules/nextjs_backend.md` と整合しますが、`0_acceptance.md` AC-6 では `frontend/src/features/preferences/data/preferences-repo.ts` と明記されています。計画書は別パスを採用しているため、受入条件との矛盾が残っています。
- 推奨対応: 正本を決めて明記してください。Next.js Route 専用 repo なら AC 側の旧パス記述を「旧記述」として修正対象に含めるべきです。

**CXR2P-02**
- 対象: §2 追加判断 I
- 判定: **MUST**
- 指摘内容: `GET /api/v1/preferences` は brief で「カテゴリ別グループ化」とされていますが、計画では DTO を flat `Preference[]` とし、カテゴリ別グループ化をクライアント `useMemo` に寄せています。設計書 §9.1 の詳細次第では乖離になり得ます。
- 推奨対応: 設計書 §9.1 が flat DTO を許容するか確認し、許容しないなら API DTO をカテゴリ別 grouped 形式に変更してください。flat にするなら設計書更新項目として明記が必要です。

**CXR2P-03**
- 対象: §4 C7「設計書微修正」
- 判定: **MUST**
- 指摘内容: 設計書更新が必要になりそうな箇所が「微修正」としか書かれておらず、何を正本から変更するのか不明です。特に DTO flat 化、repo 配置、取得ソート順、削除済み 404 仕様は明示が必要です。
- 推奨対応: C7 にまとめず、計画段階で「設計書更新対象」を列挙してください。

**CXR2P-04**
- 対象: §2 追加判断 G
- 判定: **NICE**
- 指摘内容: `.limit(200)` と `updated_at desc + weight desc` は設計書 §10 の 200 件上限とは整合しますが、ソート仕様は設計書抜粋にはありません。
- 推奨対応: 表示順が仕様になるなら設計書または計画に「暫定 UI 表示順」として明記してください。

---

### B. プロジェクト規約 (`.claude/rules/`) 違反の有無

**CXR2P-05**
- 対象: §3 API route 計画
- 判定: **MUST**
- 指摘内容: `rules/nextjs_backend.md` は route を `validate → auth → repo → response` としていますが、計画書には GET / PATCH / DELETE それぞれの認証必須、ログ `requestId + userId + action`、DTO 出力の具体化が不足しています。AC-1 にもログ要件があります。
- 推奨対応: route 実装方針に、各 route の処理順序、ログ項目、レスポンス DTO schema を明記してください。

**CXR2P-06**
- 対象: §3 `schema.ts`
- 判定: **MUST**
- 指摘内容: Zod 入力検証は明記されていますが、出力 DTO の Zod 検証または DTO 生成境界が計画にありません。規約は「出力は response DTO」を要求しています。
- 推奨対応: `PreferenceDtoSchema` / `PreferencesResponseSchema` などを定義し、DB row から DTO への変換責務を repo または mapper に寄せる計画を追加してください。

**CXR2P-07**
- 対象: §3 UI component 計画
- 判定: **NICE**
- 指摘内容: `"use client"` を `PreferencesContainer.tsx` のみに置く方針は frontend 規約と概ね整合します。ただし delete dialog や row 側にイベントハンドラを持たせる場合、それらも client component になる可能性があります。
- 推奨対応: container が状態とイベントを持ち、presentational component は props だけにするのか、各 component に `"use client"` を置くのかを明記してください。

---

### C. 受入条件 (0_acceptance.md) の充足可能性

**CXR2P-08**
- 対象: §3 テスト 8 本
- 判定: **BLOCKER**
- 指摘内容: AC-5 は「repo 全メソッド 正常+異常」「decay 境界条件」「component 削除フロー、空状態/正常/エラー」を要求していますが、計画のテスト数・粒度では不足する可能性が高いです。特に一括削除、PATCH 失敗 rollback、DELETE 失敗時 toast + refetch、既削除 404、他人レコード 404、Zod 400 の網羅が見えません。
- 推奨対応: テスト計画を AC 単位に展開し、最低限以下を追加してください: route 400/401/404/204、repo owner guard、bulk delete 成功/部分失敗、optimistic rollback、empty/error UI。

**CXR2P-09**
- 対象: §4 C6
- 判定: **MUST**
- 指摘内容: AC-3 は「一括削除: checkbox → 確認 → 連続 DELETE」まで要求しますが、計画の component 一覧に checkbox/bulk action 用 component または状態設計がありません。
- 推奨対応: 選択 state、全選択/個別選択、bulk confirm dialog、連続 DELETE の失敗時挙動を計画に追加してください。

**CXR2P-10**
- 対象: §4 C7「SettingsSidebar」
- 判定: **NICE**
- 指摘内容: `SettingsSidebar` は acceptance に直接出ていません。`/settings/preferences` への導線として必要ならよいですが、C7 に設計書修正と lint/build まで混在しており、コミット粒度が曖昧です。
- 推奨対応: Sidebar 変更が必須導線なら C5 に含めるか、C7 は検証/ドキュメントだけに分離してください。

---

### D. スコープ遵守

**CXR2P-11**
- 対象: §4 C4 `shadcn accordion 追加`
- 判定: **NICE**
- 指摘内容: shadcn component 追加は UI 実装に必要ならスコープ内ですが、生成に伴う広範な `components/ui/*` 差分が出る可能性があります。規約上、直接改造は禁止です。
- 推奨対応: 追加のみで既存 shadcn component の直接改造なし、と計画に明記してください。

**CXR2P-12**
- 対象: §4 全体
- 判定: **MUST**
- 指摘内容: 非スコープ機能を触らない方針は brief にありますが、計画書側には「Go/Python worker 変更ゼロ」「LLM 削除意図検出なし」「F-L-01/03/04/F-K-02 なし」の検査方法がありません。
- 推奨対応: PR 前チェックに changed files 確認を追加し、非スコープ領域に差分がないことを PR 説明へ明記してください。

---

### E. 実装上のリスク / 抜け漏れ

**CXR2P-13**
- 対象: §6 R-3
- 判定: **MUST**
- 指摘内容: 「supabaseAdmin() で RLS バイパスなので問題なし」は表現として危険です。RLS をバイパスするからこそ、`.eq("user_id", userId)` の付け忘れが即データ漏洩になります。
- 推奨対応: repo 全メソッドで `user_id` と `is_deleted=false` を必須条件にする helper を作る、またはテストで他人レコード非取得/非更新/非削除を必ず検証してください。

**CXR2P-14**
- 対象: §2 追加判断 G / effective_weight 計算
- 判定: **MUST**
- 指摘内容: `updated_at` を JS `Date` で比較して decay days を出す場合、Postgres `timestamptz` とサーバ TZ の扱いを誤ると effective_weight がずれます。
- 推奨対応: ISO 8601 UTC として parse し、`Date.now()` との差分を ms で計算すること、負値は clamp することを `decay.ts` の仕様とテストに明記してください。

**CXR2P-15**
- 対象: §2 追加判断 G
- 判定: **NICE**
- 指摘内容: `.limit(200)` 後に JS で effective_weight を計算する方針は妥当ですが、「上位 200 件」の基準が `updated_at desc + weight desc` になります。effective_weight 順の上位 200 件ではありません。
- 推奨対応: 200 件上限が「取得上限」なのか「effective_weight 計算後の表示上限」なのかを明記してください。

**CXR2P-16**
- 対象: §4 C5/C6
- 判定: **MUST**
- 指摘内容: 楽観的更新の rollback 戦略が weight 編集には触れられていますが、削除・一括削除の rollback/refetch 方針が不足しています。AC-3 は失敗時エラー toast + 再フェッチを要求します。
- 推奨対応: DELETE 成功時は local remove、失敗時は toast + full refetch、一括削除は全件完了後に refetch、部分失敗時の toast 文言と disabled 状態を計画してください。

**CXR2P-17**
- 対象: §4 7 コミット計画
- 判定: **NICE**
- 指摘内容: API、repo、UI、削除、一括削除、テスト、lint/build まで 1 セッションで完走するにはやや広いです。特に route test と component test が詰まりやすいです。
- 推奨対応: 実装順は API + repo + tests を先に完了し、その後 UI を最小実装、最後に bulk delete とテストへ進む形にしてください。C4 の shadcn 追加は UI コミットへ統合してもよいです。

---

**Codex 総評**

現状の計画は大枠では設計書・規約に沿っていますが、`repo` パス矛盾、DTO grouped/flat の扱い、テスト網羅、一括削除、RLS バイパス時の owner guard が未解決です。特に CXR2P-08 は AC-5 を満たせないリスクが高いため、実装前にテスト計画を AC ベースへ分解するべきです。

---

## 補足

- レビューに使用した Codex コマンド: `codex exec --model gpt-5.5 -c model_reasoning_effort="medium" --sandbox read-only --skip-git-repo-check --output-last-message <tempfile> -`
- モデル: gpt-5.5 (reasoning effort: medium)
- 本レビューは at-plan-reviewer (Sonnet 4.6) が Codex に独立レビューを委託した結果です。Opus 側の判断とは独立して記録します。
