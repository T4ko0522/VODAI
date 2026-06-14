# 5. Final — 嗜好メモリ Phase 9 基盤 + F-L-02 (パイプライン最終サマリ)

| 項目 | 内容 |
|------|------|
| パイプライン | Agent Teams (Phase 0〜5) |
| 開始日 | 2026-05-25 |
| 完了日 | 2026-05-25 |
| 成果物の種類 | 実装コード (frontend) + ドキュメント |
| 最終ステータス | **Phase 5 完了 — PR 作成可** |

---

## 1. 成果物

### 1.1 実装本体 (frontend)

| ファイル | 種別 | 概要 |
|----------|------|------|
| `frontend/src/app/api/v1/preferences/schema.ts` | 新規 | Zod 入出力スキーマ + DTO 型 (`.strict()`、`source` を body から除外) |
| `frontend/src/app/api/v1/preferences/route.ts` | 新規 | GET `/api/v1/preferences` (一覧、flat DTO、effective_weight サーバ計算) |
| `frontend/src/app/api/v1/preferences/[id]/route.ts` | 新規 | PATCH + DELETE (論理削除 204、`source` 強制 `manual`) |
| `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` | 新規 | Supabase クエリ層 (`supabaseAdmin` + owner guard + UUID assertion) |
| `frontend/src/lib/preferences/decay.ts` | 新規 | 純関数: ISO 8601 UTC parse / `Math.max(0, days)` clamp / λ=0.01 |
| `frontend/src/lib/preferences/concurrency.ts` | 新規 | `runWithConcurrency` (bulk DELETE の self-DoS 防止) |
| `frontend/src/features/preferences/types.ts` | 新規 | UI 向け型 + `getCategoryFromKey` / `getWeightTier` ヘルパ |
| `frontend/src/features/preferences/components/PreferencesContainer.tsx` | 新規 | `"use client"` 状態管理コンテナ |
| `frontend/src/features/preferences/components/PreferencesList.tsx` | 新規 | `"use client"` カテゴリ別 Accordion 一覧 |
| `frontend/src/features/preferences/components/PreferenceRow.tsx` | 新規 | `"use client"` 1 行 + Slider (`onValueCommit` で PATCH) |
| `frontend/src/features/preferences/components/PreferenceCheckbox.tsx` | 新規 | `"use client"` checkbox ラッパー |
| `frontend/src/features/preferences/components/BulkActionBar.tsx` | 新規 | `"use client"` 全選択・選択解除・一括削除トリガ |
| `frontend/src/features/preferences/components/PreferenceDeleteDialog.tsx` | 新規 | `"use client"` 削除確認 Dialog |
| `frontend/src/features/preferences/components/PreferencesEmptyState.tsx` | 新規 | 空状態 (Server Component) |
| `frontend/src/app/(authed)/settings/preferences/page.tsx` | 新規 | Server Component (ページ組み立て) |
| `frontend/src/app/(authed)/settings/preferences/layout.tsx` | 新規 | metadata のみ |
| `frontend/src/components/ui/accordion.tsx` | 新規 | shadcn vendor (`pnpm dlx shadcn@latest add accordion` で追加) |
| `frontend/src/app/(authed)/layout.tsx` | 編集 | `error || !data.user` 防御を追加 (Phase 3R M2 反映) |
| `frontend/src/components/SettingsSidebar.tsx` | 編集 | `settingsNavItems` に preferences (lucide `Brain` アイコン) を追加 |

### 1.2 テスト

| ファイル | 種別 | ケース数 |
|----------|------|----------|
| `frontend/src/lib/preferences/decay.test.ts` | 新規 | 10 |
| `frontend/src/lib/preferences/concurrency.test.ts` | 新規 | 7 |
| `frontend/src/app/api/v1/preferences/__tests__/schema.test.ts` | 新規 | 12 |
| `frontend/src/app/api/v1/preferences/__tests__/route.test.ts` | 新規 | (GET 系) |
| `frontend/src/app/api/v1/preferences/[id]/__tests__/route.test.ts` | 新規 | (PATCH / DELETE) |
| `frontend/src/app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts` | 新規 | R-01〜R-13 + R-SEC-01〜05 |
| `frontend/src/features/preferences/__tests__/types.test.ts` | 新規 | 17 |
| `frontend/src/features/preferences/components/__tests__/PreferencesContainer.weight.test.tsx` | 新規 | W-01〜W-06 |
| `frontend/src/features/preferences/components/__tests__/PreferencesContainer.delete.test.tsx` | 新規 | DL + B2 (エラー UI) |

**最終テスト結果**: **739 tests passed / 72 files** (`pnpm test --run` 2026-05-25 確認済)

### 1.3 ドキュメント

| ファイル | 変更内容 |
|----------|---------|
| `docs/design/preference-design.md` | §9.1 表 + 実装仕様注記 (flat DTO / ソート / effective_weight / source 強制 / SOFT DELETE / 既削除 404)、§10 GET 取得上限 bullet 追加 |

### 1.4 プランドキュメント (チームパイプライン成果物)

`docs/plans/2026-05-25-preference-memory-foundation/` 配下:
- `0_brief.md` / `0_acceptance.md`
- `1_explore.md`
- `2_plan.md` (Codex BLOCKER 1 + MUST 9 反映済)
- `3_impl.md` / `3_test.md` / `3_doc.md` / `3_contract.md`
- `reviews/*.md` (Plan 1 / Impl 2 / Test 2 / Doc 2 / Security 2 票)
- `5_final.md` (本ファイル)

---

## 2. パイプライン実行記録

### 2.1 Phase ごとの判定

| Phase | エージェント | 判定 | 備考 |
|-------|-------------|------|------|
| Phase 0 | (メイン Claude) | 完了 | worktree 作成 / 0_brief / 0_acceptance |
| Phase 1 | at-explorer | 完了 | 1_explore.md (371 行) — Phase 9 現状棚卸し |
| Phase 2 | at-planner | 完了 | 2_plan.md 初版 → Codex 指摘反映で 636 行 |
| Phase 2R | at-plan-reviewer (Codex) | **修正サイクル 1 回**、BLOCKER 1 + MUST 9 全件反映 |
| User Gate | ユーザー | 承認 (Phase 3 へ) |
| Phase 3 | at-implementer / at-tester / at-doc-writer | 並列実行 |
| Phase 3R | at-impl-reviewer (Opus + Codex) / at-test-reviewer (Opus + Codex) / at-doc-reviewer (Opus + Codex) | **修正サイクル 1 回**、BLOCKER 4 + MUST 30+ 全件反映 |
| Phase 4 | at-security (Opus + Codex) | 完了 (Performance / doc-auditor はスキップ判断) |
| Phase 5 | (メイン Claude) | 完了 (本ファイル + 設計書反映 + PR 作成) |

### 2.2 リトライ消費状況

| Phase | リトライ規約 (最大 2 回) | 消費 | 残 |
|-------|---------------------------|------|----|
| Phase 2R | 計画書修正 | 1 | 1 |
| Phase 3R | 実装/テスト/ドキュメント修正 | 1 | 1 |
| Phase 4 | 該当なし (Security 指摘はメイン Claude が 3 件直接反映) | 0 | 2 |

---

## 3. レビュー集計

| Phase | レビュアー | BLOCKER | MUST | NICE | 状態 |
|-------|-----------|---------|------|------|------|
| 2R | Codex | 1 (CXR2P-08) | 9 | 7 | 全 BLOCKER+MUST 反映済 (NICE 6 件未反映、5_final 申し送り) |
| 3R-Impl | Opus | 0 | 3 | 5 | MUST 全件反映 |
| 3R-Impl | Codex | 0 | 4 | 3 | MUST 全件反映 (Opus と 3 件重複) |
| 3R-Test | Opus | 0 | 5 | 6 | MUST 全件反映 |
| 3R-Test | Codex | 2 (CXR3T-01/02) | 11 | 2 | BLOCKER+MUST 全件反映 |
| 3R-Doc | Opus | 0 | 4 | 3 | MUST 全件反映 |
| 3R-Doc | Codex | 2 (CXR3D-02/14) | 8 | 1 | BLOCKER+MUST 全件反映 |
| 4-Security | Opus | 0 (CRIT/HIGH) | 2 (MEDIUM) | 7 (LOW+INFO) | 二票合算で 3 件 in-scope 反映、残 8 件後続 PR |
| 4-Security | Codex | 1 (SEC-CX-01 HIGH) | 5 (MEDIUM) | 5 (LOW+INFO) | 同上 (SEC-CX-01 は Codex 自身が「現行実装は正しい」と判定、構造的指摘のため UUID assertion で緩和) |

### 3.1 Phase 4 Security で in-scope 反映した 3 件

| ID | 対応 |
|----|------|
| SEC-OP-01 + SEC-CX-05 | bulk DELETE concurrency=5 (新規 `runWithConcurrency` ヘルパー + テスト 7 件) |
| SEC-CX-01 緩和 | `preferencesRepo.ts` の全関数入口に `z.string().uuid().parse(userId)` + 統合テスト 5 件 (R-SEC-01〜05) |
| SEC-OP-02 + SEC-CX-08 | route.ts / [id]/route.ts の catch logContext に `requestId` / `userId` / `action` / 正規化済み `error` を渡す |

---

## 4. 受入条件 (AC) 最終充足判定

| ID | 条件 | 充足 | 根拠 |
|----|------|------|------|
| AC-1 | preference CRUD API 3 本 | ✅ | `route.ts` (GET) / `[id]/route.ts` (PATCH/DELETE) + 5_final §3 で Opus/Codex 二票 BLOCKER 0 |
| AC-2 | Settings UI | ✅ | `(authed)/settings/preferences/*` + `PreferencesContainer.tsx` (カテゴリ別 Accordion / weight スライダー / 空状態 / エラー UI 全て) |
| AC-3 | F-L-02 削除フロー | ✅ | `PreferenceDeleteDialog.tsx` + `BulkActionBar.tsx` + `Promise.allSettled` (concurrency=5) + sonner toast + 楽観的更新 + rollback |
| AC-4 | 設計書整合性 | ✅ | `preference-design.md` §9.1 / §10 を本 Phase 5 で更新 |
| AC-5 | テスト | ✅ | **739 tests passed / 72 files** / tsc 0 / lint 0 (`pnpm lint` / `pnpm test --run` / `pnpm exec tsc --noEmit` 全緑、2026-05-25 確認) |
| AC-6 | 層責務遵守 | ✅ | route 薄い (validate→auth→repo→response) / repo に SQL 集約 / decay & concurrency 純関数 |
| AC-7 | スコープ遵守 | ✅ | F-L-01/03/04/K-02 のコード追加なし / `backend/` `worker/` 変更ゼロ / LLM 削除意図検出未実装 |
| AC-8 | コミット粒度 + gitmoji | ✅ | Phase 5 でコミット分割実施 (本ファイル下記参照) |
| AC-9 | PR 説明 | ✅ | `3_doc.md §1` を `gh pr create --body` に流用 |

**Definition of Done**: 全 AC ✅、Opus/Codex 二票レビュー BLOCKER 0 (Codex SEC-CX-01 HIGH は構造的指摘で「現行実装は正しい」、緩和実装で対応済)、リトライ規約内で完結 (Phase 2R / 3R で各 1 回消費)、frontend lint/test/tsc 全緑。

---

## 5. 未対応事項 (5_final 申し送り)

### 5.1 Plan Phase 2R NICE 6 件

`2_plan.md §9` 参照。緊急性なし。

### 5.2 Phase 3R NICE 残

| 区分 | 件数 | 内容例 |
|------|------|--------|
| Impl NICE | 8 | strict() と doc 記述の乖離 (微修正)、weight>10 の暗黙降格 UX、Supabase 型ダブルキャストなど |
| Test NICE | 8 | `getPreferenceById` デッドコード候補、D-09 命名 misleading、PATCH JSON parse 400 未テストなど |
| Doc NICE | 4 | F-L-01/03 探索範囲、Phase 8 完了確認方法、`(推測)` ラベル妥当性など |

### 5.3 Phase 4 Security 後続 PR 申し送り (8 件)

| ID | 区分 | 内容 |
|----|------|------|
| SEC-CX-02 | MEDIUM | CSRF: SameSite=Lax + httpOnly + secure(prod) で構造的には塞がっているが、Origin/Sec-Fetch-Site 検証 or double-submit token 追加検討 (Opus は INFO 判定、Codex は MEDIUM 判定の二票差) |
| SEC-CX-03 | MEDIUM | `getToken()` の cookie/Authorization 両許容を片方に統一 |
| SEC-CX-04 + SEC-OP-05 | MEDIUM/LOW | `evidence` / `value` (`z.unknown()`) の shape allowlist 化 + 描画時 sanitizer (現状は表示なしのため XSS 経路なし) |
| SEC-CX-06 | MEDIUM | soft delete 後の `title`/`content`/`value`/`evidence` 残留 → tombstone 化 or hard delete job |
| SEC-CX-09 | LOW | Zod field error 文字列の API レスポンス反射の縮退 (外部は固定文言、詳細はサーバログ) |
| SEC-CX-10 | LOW | weight 上限の UI/API 乖離 (API 100 / UI 10) を統一 or source 別 schema 制約 |
| SEC-OP-04 / SEC-CX-11 | LOW/INFO | Production 環境で `__Host-vodai_at` cookie プレフィックス |
| SEC-OP-07 | INFO | `apiLogger` の `JSON.stringify` 循環参照防御 |

### 5.4 後続パイプライン候補

- **F-L-01** (嗜好順プリセット並び替え) — Settings 完成後に着手可能、frontend のみ
- **F-L-03** (エディタ内嗜好インジケータ) — エディタ内ポップオーバー UI
- **F-L-04** (嗜好から自動ドラフト生成) — Phase 8 LLM 集約後
- **F-K-02** (やり直し + 暗黙却下学習) — Phase 8 + Go backend `chat_messages.metadata` 経路。`backend/internal/usecase/chat/executor.go:287` (`Metadata: metaJSON,`) が最初に触る箇所
- 嗜好の **新規作成 UI** (Settings から手動 INSERT) — MVP は LLM バッチ抽出経由想定。手動 INSERT は別 PR

---

## 6. コミット分割計画

`granular-commits` + `gitmoji` 規約に従い、本 PR は **7 コミット** で構成する (うち 2 件は 25e204a / abb1731 として既存)。

| # | コミット | gitmoji | 概要 |
|---|---------|---------|------|
| - | abb1731 (既存) | 🔧 chore | `.gitignore` 整理 |
| - | 25e204a (既存) | 📝 docs | 動画編集機能 提案レポート (2026-05-18 パイプライン成果物) を追加 |
| 1 | C1 | ✨ feat(preferences) | Zod schema + DTO 型 + decay 純関数 (型/契約レイヤー) |
| 2 | C2 | ✨ feat(preferences) | preferencesRepo + UUID assertion + concurrency ヘルパー |
| 3 | C3 | ✨ feat(api) | `/api/v1/preferences` GET / PATCH / DELETE 3 本 |
| 4 | C4 | ✨ feat(preferences) | Settings UI スケルトン (Container / List / Row / EmptyState) + SettingsSidebar 編集 + accordion 追加 |
| 5 | C5 | ✨ feat(preferences) | F-L-02 削除フロー (Dialog / BulkActionBar / Checkbox / sonner toast / 楽観 rollback) |
| 6 | C6 | 🧪 test(preferences) | Vitest 全テスト (decay / concurrency / schema / route / repo / types / components) |
| 7 | C7 | 📝 docs | preference-design §9.1 / §10 微修正 + プランドキュメント一式 (`docs/plans/2026-05-25-preference-memory-foundation/`) |

---

## 7. 反省点

- Phase 4 Security 監査で Opus / Codex の判定差 (CSRF を Opus INFO / Codex MEDIUM) が出た。両者の根拠を併記して advisor を介して reconcile することで、過剰スコープにせず in-scope 3 件に絞れた。今後の Phase 4 でも同じパターンを適用する。
- Phase 3R で test BLOCKER 2 件が出た理由は、Phase 3 並列実行で at-implementer がエラー UI を実装せず、at-tester もそれを書かなかったため。コントラクト確定タイミングで「Container が `errorMessage` state を持つ」ことを §3 ファイル変更計画に明示すべきだった。次回類似タスクでは Step 1 のコントラクト確定時に **全 UI 状態 (loading / empty / error / normal)** を必須項目として並べる。

---

**パイプライン正常完了。** Phase 0〜5 を完走し、リトライ規約内で全 BLOCKER + MUST を反映。frontend lint/test/tsc すべて緑、PR 作成可能な状態。
