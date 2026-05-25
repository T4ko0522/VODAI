# ドキュメント変更要旨

## 構成案

- §1: PR 説明文ドラフト (Phase 5 で `gh pr create --body` に使う)
- §2: `docs/design/preference-design.md` への微修正案 + diff スケッチ (未適用、Phase 5 で適用予定)
- §3: README 追記案 (追記なし判定 + 理由)
- §4: 移行ガイド
- §5: 後続パイプラインへの申し送り

---

## 反映先

| ファイル | 種別 | 概要 |
| --- | --- | --- |
| `docs/design/preference-design.md` | 更新 (Phase 5 で適用予定、未適用) | §9.1 API エンドポイント表に DTO・動作仕様を追記、§10 制約に取得仕様 bullet を追加 |
| `docs/plans/2026-05-25-preference-memory-foundation/3_doc.md` | 新規 (本ファイル) | ドキュメント構成案・diff スケッチ |

---

## §1 PR 説明文ドラフト

> Phase 5 で `gh pr create --body` の値として使う。
> フェンス (` ```markdown ` 〜 ` ``` `) 内側のテキストのみを `--body` に渡すこと。

```markdown
## 概要

嗜好メモリ Phase 9 の基盤実装として、嗜好 CRUD API 3 本と Settings UI (`/settings/preferences`) を追加し、F-L-02「これ忘れて」の frontend スコープ (単体削除・一括削除) を実装する。F-L-01 / F-L-03 / F-L-04 / F-K-02、および Go / Python / LLM 経路は本 PR ではスコープ外。

> コミット `abb1731` (chore: 整理) と `25e204a` (嗜好メモリ下調べ docs) は別作業由来のコミットが本 PR ブランチに含まれている。実質的な変更はそれ以降のコミットから。

---

## 含まれる変更

### 新規ファイル

| パス | 概要 |
| --- | --- |
| `frontend/src/app/api/v1/preferences/schema.ts` | Zod 入出力スキーマ + DTO 型 (`.strict()` 採用、`source` 含む body は 400) |
| `frontend/src/app/api/v1/preferences/route.ts` | GET 一覧 |
| `frontend/src/app/api/v1/preferences/[id]/route.ts` | PATCH + DELETE |
| `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` | Supabase クエリ層 |
| `frontend/src/lib/preferences/decay.ts` | 純関数: effective_weight 計算 |
| `frontend/src/features/preferences/types.ts` | UI 向け型 + ヘルパ |
| `frontend/src/features/preferences/components/PreferencesContainer.tsx` | "use client" — 状態管理 |
| `frontend/src/features/preferences/components/PreferencesList.tsx` | "use client" — カテゴリ別 Accordion 一覧 (Accordion の開閉 state 都合で Client 必須) |
| `frontend/src/features/preferences/components/PreferenceRow.tsx` | "use client" 1 行コンポーネント |
| `frontend/src/features/preferences/components/PreferenceCheckbox.tsx` | "use client" Checkbox ラッパー |
| `frontend/src/features/preferences/components/BulkActionBar.tsx` | "use client" 一括削除バー |
| `frontend/src/features/preferences/components/PreferenceDeleteDialog.tsx` | "use client" 削除確認 Dialog |
| `frontend/src/features/preferences/components/PreferencesEmptyState.tsx` | 空状態 UI (Server Component) |
| `frontend/src/app/(authed)/settings/preferences/page.tsx` | Server Component — ページ組み立て |
| `frontend/src/app/(authed)/settings/preferences/layout.tsx` | metadata のみ |
| `frontend/src/components/ui/accordion.tsx` | shadcn vendor 追加 |

### 編集ファイル

| パス | 概要 |
| --- | --- |
| `frontend/src/components/SettingsSidebar.tsx` | `settingsNavItems` に嗜好ページを追加 |
| `docs/design/preference-design.md` | §9.1 API 仕様を実装整合に更新 (Phase 5 で適用予定) |

### プランドキュメント (チームパイプライン成果物)

`docs/plans/2026-05-25-preference-memory-foundation/` 配下 (チームパイプライン成果物。レビュー対象は実装コード。プラン docs は履歴記録として残置):
- `0_acceptance.md` / `0_brief.md` / `1_explore.md` / `2_plan.md` / `3_contract.md` /
  `3_doc.md` / `3_impl.md` / `3_test.md` / `reviews/*.md`

### AC 対応表

| AC | 充足箇所 |
| --- | --- |
| AC-1: CRUD API 3 本 | `route.ts` / `[id]/route.ts` / `preferencesRepo.ts` / `decay.ts` / `schema.ts` |
| AC-2: Settings UI | `page.tsx` / `PreferencesContainer.tsx` / `PreferencesList.tsx` / `PreferenceRow.tsx` / `PreferencesEmptyState.tsx` / `accordion.tsx` |
| AC-3: F-L-02 削除フロー | `PreferenceDeleteDialog.tsx` / `PreferenceCheckbox.tsx` / `BulkActionBar.tsx` + Container 削除ハンドラ |
| AC-4: 設計書整合 | `docs/design/preference-design.md` §9.1 更新 (Phase 5 適用予定) |
| AC-5: テスト | ✅ Vitest 727 tests passed (71 files) / tsc エラー 0 / lint エラー 0 (実施済 2026-05-25) |
| AC-6: 層責務 | repo 分離 / route は validate→auth→repo→response / decay.ts 純関数 |
| AC-7: スコープ遵守 | 後述の「含まれない変更」および DoD スコープ確認コマンド結果を参照 |
| AC-8: コミット粒度 | 7 コミット (C1〜C7)、全コミットに gitmoji |
| AC-9: PR 説明 | 本文書 |

---

## 含まれない変更

- **F-L-01** (嗜好順プリセット並び替え) — 後続パイプライン (§5 参照)
- **F-L-03** (エディタ内嗜好インジケータ) — 後続パイプライン (§5 参照)
- **F-L-04** (嗜好から自動ドラフト生成 — Phase 8 LLM 集約後) — 後続パイプライン (§5 参照)
- **F-K-02** (やり直し + 暗黙却下学習 — Phase 8 + Go backend) — 後続パイプライン (§5 参照)
- Go backend (`backend/`) への変更: ゼロ
- Python worker (`worker/`) への変更: ゼロ
- LLM 経路の「これ忘れて」検出: Phase 8 以降
- 嗜好の新規作成 UI (Settings から手動 INSERT): 別 PR 検討

---

## テスト計画サマリ

preference 関連の純増分 (8 ファイル / 92 ケース):

| カテゴリ | テストファイル | ケース数 |
| --- | --- | --- |
| decay 純関数 | `decay.test.ts` | D-01〜D-10 (10 件) |
| Zod スキーマ | `schema.test.ts` | S-01〜S-09 + 境界値 3 件 (12 件) |
| repo (Supabase mock) | `preferencesRepo.test.ts` | R-01〜R-13 (13 件) |
| GET route | `route.test.ts` | G-01〜G-05 + 200 件上限 (6 件) |
| PATCH/DELETE route | `[id]/route.test.ts` | P-01〜P-12 + 不正 UUID DELETE + title/tags 更新 (18 件) |
| UI 型ヘルパ | `types.test.ts` | T-01〜T-06 + 境界値 11 件 (17 件) |
| weight 編集 UI | `PreferencesContainer.weight.test.tsx` | W-01〜W-06 (6 件) |
| 削除フロー UI | `PreferencesContainer.delete.test.tsx` | DL-01〜DL-10 (10 件) |
| **preference 純増合計** | | **92 件** |

スイート全体 (既存テスト含む):

```
Test Files  71 passed (71)
Tests       727 passed (727)
Start at    (Phase 3R 実行 2026-05-25)
tsc --noEmit: エラー 0 件
lint: エラー 0 件 (exit code 0)
```

品質チェック実施済み (Phase 3R 完了時点):

```
pnpm --dir frontend exec tsc --noEmit  → exit code 0 (エラー 0)
pnpm --dir frontend lint               → exit code 0 (エラー 0)
pnpm exec vitest run <preference 8 files> → Tests 92 passed
(スイート全体 lint / build は Phase 5 で最終確認)
```

---

## レビュー観点 (reviewer 向け)

### Server / Client Component 境界

- `page.tsx` / `layout.tsx` / `PreferencesEmptyState.tsx` は Server Component (`"use client"` なし)
- `PreferencesContainer.tsx` / `PreferencesList.tsx` / `PreferenceRow.tsx` / `PreferenceCheckbox.tsx` / `BulkActionBar.tsx` / `PreferenceDeleteDialog.tsx` は `"use client"` 必須 (useState / onClick / onChange または Accordion 開閉 state を持つ)
- `"use client"` 境界違反は `pnpm --dir frontend build` のエラーで検出できる

### owner guard (セキュリティ)

- `supabaseAdmin()` は service_role キーで **RLS をバイパス**するため、全 repo メソッドで `.eq("user_id", userId)` が必須
- mutation 系 (`updatePreference` / `softDeletePreference`) はさらに `.eq("is_deleted", false)` を必須付与
- テスト R-03 / R-05 / R-08 / R-12 で他人レコードが見えない / 更新できない / 削除できないを必須検証

### decay 仕様

- `effective_weight = weight × exp(-λ × days)`, λ = 0.01 (半減期 ≈ 69 日)
- `days` が負値 (updated_at が未来) の場合は `Math.max(0, days)` でクランプ
- 結果は `0 < effective <= weight` を保証 (days >= 0, λ >= 0 のため)

### weight UI / API 上限の意図的差異

- API Zod スキーマ: `0.1 〜 100.0` (DB CHECK + 設計書 §5.3 整合。Go バッチが大きな値を書く経路を閉じない)
- UI スライダー: `0.1 〜 10.0` (AC-2 準拠、手動操作の UX 都合)
- 両者の差異は意図的。AC-1 / AC-2 に明示済み

### PATCH strict 方針

- `PatchPreferenceRequestSchema` に `.strict()` を適用済み (schema.ts:10 参照)
- `source` フィールドをリクエストに含めると Zod が 400 を返す (S-05 テストで検証済み)
- `source = "manual"` への強制書き換えは `preferencesRepo.updatePreference()` 内部で実施 (リクエスト層では source を扱わない)

### SOFT DELETE の 404 制御

- `softDeletePreference()` の WHERE 条件に `.eq("is_deleted", false)` を含める
- 既論理削除レコードは UPDATE 対象から外れ 0 行返り → route が 404 を返す (追加判断 F)

### flat DTO + effective_weight

- GET レスポンスは flat `Preference[]` (カテゴリフィールドなし)。カテゴリ分類はクライアントの `getCategoryFromKey(key)` が担う
- `effective_weight` はサーバ計算済みで各 DTO アイテムに含まれる (クライアントでの再計算不要)

---

## DoD チェックリスト

- ✅ `pnpm --dir frontend exec tsc --noEmit` エラー 0 (Phase 3R 実施済み)
- ✅ `pnpm exec vitest run <preference 8 files>` 92 tests passed (Phase 3R 実施済み)
- ✅ スイート全体 `727 tests passed (71 files)` (Phase 3R 実施済み)
- ✅ `pnpm --dir frontend lint` エラー 0 / exit code 0 (Phase 3R 実施済み)
- [ ] `pnpm --dir frontend build` 緑 — Phase 5 で最終確認
- [ ] `git diff --stat origin/master..HEAD -- backend/ worker/ frontend/src/features/editor` 差分ゼロ
  - 結果: (Phase 5 で貼る)
- [ ] `git grep -nE "F-K-02|F-L-01|F-L-03|F-L-04" -- frontend/src` がドキュメント以外でヒットゼロ
  - 結果: (Phase 5 で貼る)
- ✅ 全 AC 確認 (AC-5 充足: 727 tests / lint 0 / tsc 0)
- [ ] コミット 7 本 (C1〜C7)、全メッセージに gitmoji — Phase 5 で確認
```

---

## §2 設計書微修正案

> **適用状態: 未適用 (Phase 5 でメイン Claude が適用予定)**
>
> `3_impl.md` Step 7 に「at-doc-writer 担当のため本実装では行わない」とあるため、本 PR では `preference-design.md` 本体を変更しない。
> Phase 5 でメイン Claude がこの diff スケッチをそのまま Edit ツールに渡せる粒度で記述する。

### 変更 1: §9.1 表の下に実装仕様注記ブロックを追加

設計書 §9.1「Next.js API Routes」表 (行 285-289) の直後、「### 9.2 Go Backend」の直前に注記ブロックを **追加** する (表自体は変更しない)。

> **注意 (CXR3D-05 対応)**: 現行表の GET 用途欄に「カテゴリ別グループ化」と記述があると実装 (flat DTO + クライアントでグループ化) と矛盾する。以下の注記で実装仕様を明確化し、表の GET 欄は変更せず注記に優先規則を持たせる。カテゴリ別グループ化の記述が表に残っている場合は Phase 5 で「クライアント側でグループ化 (注記参照)」に改める。

**before:**

```markdown
| `DELETE` | `/api/v1/preferences/:id` | 論理削除 |

### 9.2 Go Backend（内部）
```

**after:**

```markdown
| `DELETE` | `/api/v1/preferences/:id` | 論理削除 |

> **実装仕様 (2026-05-25 確定)**
>
> - **GET レスポンス DTO**: flat `Preference[]`。カテゴリ別グループ化はクライアント側で `getCategoryFromKey(key)` を呼んで派生する。DTO に `category` フィールドは含まない。
> - **GET ソート・上限**: DB 取得は `updated_at desc` + `weight desc` の複合ソート、`.limit(200)`。表示時のカテゴリ内ソートはクライアントで `effective_weight` 降順を適用する。
> - **effective_weight**: API 計算済み (`λ = 0.01`、§5.2 参照)。各 DTO アイテムに `effective_weight: number` が含まれる。
> - **PATCH `source` 強制書き換え**: リクエストボディに `source` を含めない。`preferencesRepo.updatePreference()` 内部で常に `source: "manual"` を注入する (§3.3 準拠)。
> - **DELETE 実装**: SOFT DELETE (`is_deleted = true`、`deleted_at = now()`)。レスポンスは 204 No Content。既に論理削除済みのレコードは 404 を返す。

### 9.2 Go Backend（内部）
```

### 変更 2: §10 制約に取得上限 bullet を追加

設計書 §10「制約・セキュリティ」の最初の bullet の **次** に 1 行を追加する。

**before:**

```markdown
- 嗜好レコード上限: 1 ユーザーあたり最大 **200 件**（論理削除除く）
- `content` の最大長: **1000 文字**
```

**after:**

```markdown
- 嗜好レコード上限: 1 ユーザーあたり最大 **200 件**（論理削除除く）
- **GET 取得上限**: `updated_at desc` + `weight desc` で **200 件** を上限として取得 (DB 取得上限)。表示時はクライアントで `effective_weight` 降順ソートを適用する。
- `content` の最大長: **1000 文字**
```

### 変更 3: §6.3 effective_weight → 高/中/低 変換閾値

設計書 §6.3「注入フォーマット」末尾の閾値表記は **既に記載済み**のため変更不要。

```
`effective_weight` を「高 / 中 / 低」に変換:
- `>= 3.0` → 高
- `>= 1.5` → 中
- `< 1.5` → 低
```

実装 (`getWeightTier()` in `features/preferences/types.ts`) がこの閾値を踏襲することを `3_impl.md` で確認済み。変更なし。

---

## §3 README 追記案

**追記なし。**

理由:

- ルート `README.md` はプロダクト概要 + 技術スタック + コマンド一覧のみで構成されており、UI ページのカタログを持たない。
- `frontend/README.md` は CLI コマンド 3 行のみの最小構成。
- `/settings/preferences` ページは `SettingsSidebar.tsx` の `settingsNavItems` 配列に追加されるため、アプリ内の発見性はサイドバーナビゲーション経由で確保される。
- F-L-01 / F-L-03 / F-L-04 の実装が揃う段階で「嗜好メモリ」セクションをまとめて README に起こすのが妥当。本 PR では書かない。

---

## §4 移行ガイド

### ユーザー向け

移行ガイドは **不要**。

理由:

- `preference_profiles` テーブルは migration 00009 (`frontend/supabase/migrations/` 配下) で既に存在しており、DB マイグレーションは不要 (1_explore.md §1 で確認済み)。
- 既存レコードがある場合の挙動:
  - `is_deleted = false` のレコードのみ `/settings/preferences` に表示される。
  - `is_deleted = true` のレコードは一覧に出ない (論理削除済み)。
  - 長期間更新のない (`updated_at` が古い) レコードは `effective_weight` が decay で低下しているが、表示上限には影響しない (200 件は DB 取得上限、weight 下限 0.1 以下は Go バッチの責務)。
- アプリはまだ本番デプロイ前のため、エンドユーザーへの通知も不要。

### 開発者向け

既存 DB の `preference_profiles` テーブルが Settings UI に出るようになる。手動で INSERT されたレコードがある場合は一覧に表示される。`weight > 0` の CHECK 制約と `is_deleted = false` フィルタは新実装に反映済み。

---

## §5 後続パイプラインへの申し送り

### F-L-01: 嗜好順プリセット並び替え

**概要**: `/settings/preferences` の Settings UI が完成したので、エディタのプリセット一覧を嗜好 `effective_weight` 降順で並び替える UX を追加する。

**最初に触るファイル**:

- `frontend/src/features/editor/types.ts` — `AppState` / `PresetItem` 等の型定義 (推測、要探索)
- `frontend/src/app/api/v1/preferences/route.ts` — 既存 GET 一覧 API を活用
- 設計書 §7.1 に「F-L-01 嗜好順プリセット並び替え」として言及あり

実装前に at-explorer で `frontend/src/features/editor/` と `frontend/src/components/` の Preset 関連コンポーネントを探索すること。

### F-L-03: エディタ内嗜好インジケータ

**概要**: エディタ操作パネルに「適用中の嗜好」ポップオーバーを追加する。

**最初に触るファイル**:

- 設計書 §7.2「エディタ内の嗜好インジケータ（将来）」が仕様の出発点
- エディタ UI のエントリは `frontend/src/features/editor/` 配下 (推測、要探索)
- 嗜好データは既存 GET `/api/v1/preferences` を呼ぶ形で連携できる

### F-L-04: 嗜好から自動ドラフト生成

**概要**: Phase 8 LLM 集約後に嗜好を活用した自動ドラフト動画生成を実装。

**前提**: Phase 8 (会話理解 LLM + システムプロンプト注入、設計書 §6) が完了していることが必須。Phase 8 の進捗は `docs/implementation/implementation-order.md` の Phase 8 ステータスを確認すること。

**最初に触るファイル (推測、未確認)**:

- `backend/internal/usecase/chat/` — LLM システムプロンプト構築ロジックが入る予定
- 設計書 §6「LLM プロンプトへの注入」が詳細仕様

### F-K-02: やり直し + 暗黙却下学習

**概要**: コード提案の「適用後 Undo」を暗黙的却下として検出し、`preference_profiles.weight` を減算する。

**前提**: Phase 8 完了後、`chat_messages.metadata.implicit_reject` 経路の実装が必要。Phase 8 の進捗は `docs/implementation/implementation-order.md` の Phase 8 ステータスを確認すること。

**最初に触るファイル**:

- `backend/internal/usecase/chat/executor.go:287` — `Metadata: metaJSON,` の代入箇所 (1_explore.md §6 の行番号 234 は誤記。実際の metadata 書き込みは 287 行目)
- 設計書 §8.2「暗黙的トラッキング (Undo 検出)」が仕様
- `backend/internal/domain/chat/model.go:82` — `Metadata json.RawMessage` フィールド定義
- timeline-history の Undo イベント検出箇所は未確認 (要 `frontend/src/features/editor/` 探索)

---

## サンプル動作確認

`decay.ts` のシグネチャと動作概要:

```typescript
// frontend/src/lib/preferences/decay.ts
export function calculateEffectiveWeight(
  weight: number,
  updatedAt: string | Date,
  now: Date = new Date(),  // デフォルトは呼び出し時刻
): number
// → weight × exp(-0.01 × days_since_updated)
// → days が負値 (未来の updated_at) は 0 にクランプ
// → 戻り値は常に 0 < result <= weight
```

API 利用例 (GET):

```
GET /api/v1/preferences
Authorization: Bearer <token>

→ 200 OK
{
  "items": [
    {
      "id": "...",
      "title": "...",
      "weight": 5.0,
      "effective_weight": 3.72,
      "source": "manual",
      ...
    }
  ]
}
```

API 利用例 (PATCH):

```
PATCH /api/v1/preferences/:id
Authorization: Bearer <token>
Content-Type: application/json

{ "weight": 7.5 }

→ 200 OK { "item": { ... } }
```

---

## 補足

- §2 の diff スケッチは Edit ツールの `old_string` が完全一致必須のため、before 側は設計書から逐語引用している。設計書を別途編集した場合は before を再読してから Edit すること。
- §5 の「最初に触るファイル」に `(推測)` を付けたものは 1_explore.md に根拠なし。後続パイプラインの Phase 1 (at-explorer) で確認すること。
- `preference-design.md` 本体の変更は Phase 5 で適用予定。本 PR (Phase 3) では diff スケッチのみを残す。

---

## Phase 3R 反映ログ

Phase 3R レビュー (Opus OPR3D-01〜OPR3D-07 / Codex CXR3D-01〜CXR3D-14) 指摘に基づき 3_doc.md を全面改修。

### B1 (Codex CXR3D-02) + M3 (Opus OPR3D-03): lint/tsc 実施済みに更新

- 旧: `pnpm --dir frontend lint # warning 0 含む` (コマンド例のみ、実行結果不明)
- 更新後: Phase 3R 実施済み結果 (lint exit code 0 / tsc エラー 0 / 727 tests passed) を §1 テスト計画サマリと DoD チェックリストに明記

### B2 (Codex CXR3D-14) + M1 (Opus OPR3D-01) + M5 (Codex CXR3D-01): テスト件数・AC-5 更新

- 旧: 71 件 (計画ベース旧値)
- 更新後:
  - preference 純増: 8 ファイル / 92 ケース (計画 78 + 境界値補足 14)
  - スイート全体: 71 ファイル / 727 ケース
  - AC 対応表 AC-5 欄を「✅ 実施済み (lint 0 / tsc 0 / 727 tests pass)」に更新
  - DoD の Vitest 行も ✅ に更新

### M2 (Opus OPR3D-02): `(計画ベース)` タグ・「差し替え予告」を解消

- 見出し「含まれる変更 (計画ベース)」→「含まれる変更」に変更
- §補足の「3_impl.md 完成後に差し替える」注記を削除
- サンプル動作確認セクションを「Phase 5 で補記する」から実際のシグネチャ例・API curl 例に更新

### M4 (Opus OPR3D-04) + M11 (Codex CXR3D-12): プラン docs ファイルリスト追加

- PR 説明文の「新規ファイル」セクションに「プランドキュメント (チームパイプライン成果物)」ブロックを追加
- `3_contract.md` を「編集ファイル」相当としてプラン docs ブロックに統合

### M6 (Codex CXR3D-03): PreferencesList.tsx の Server/Client 誤記を修正

- 旧: `PreferencesList.tsx` を Server Component と記述
- 更新後: `"use client"` クライアントコンポーネントに修正 (実コード確認: frontend/src/features/preferences/components/PreferencesList.tsx:1)

### M7 (Codex CXR3D-04): PATCH strict 方針を明示

- schema.ts:10 の `.strict()` 採用を §1 新規ファイル表と「PATCH strict 方針」レビュー観点に追記
- S-05 テスト (source 含むと 400) と整合することを明記

### M8 (Codex CXR3D-05): §9.1 GET 用途記述と flat DTO の矛盾を明確化

- §2 設計書微修正案の変更 1 に CXR3D-05 対応注記を追加
- flat DTO + サーバ計算 effective_weight をレビュー観点にも追記

### M9 (Codex CXR3D-09): スコープ外 F-L-01〜F-K-02 の明示強化

- 「含まれない変更」セクションに「§5 参照」リンクを追加

### M10 (Codex CXR3D-10) + OPR3D-05: executor.go 行番号修正

- 旧: `executor.go:234` (エラーログ行)
- 更新後: `executor.go:287` (`Metadata: metaJSON,` 代入箇所、実コード確認済み)
- 誤記の出典 (1_explore.md §6) も注記として追記

### M12 (Codex CXR3D-13): 設計書更新の適用済み/未適用を明示

- 反映先テーブルと §2 冒頭に「未適用 (Phase 5 で適用予定)」を明記
