# 2. 実装計画 — 嗜好メモリ Phase 9 基盤 + F-L-02 frontend (Codex Phase 2R 反映済)

## §1 概要

`preference_profiles` テーブル (migration 00009) は既存だがアプリ層が未着手。本 PR では **嗜好メモリ運用の最小基盤** (`GET / PATCH / DELETE /api/v1/preferences`) と **F-L-02「これ忘れて」の frontend スコープ** (`/settings/preferences` の一覧・weight 調整・単体削除・一括削除) を一括で実装する。

F-L-02 の LLM 経路 (チャットからの削除意図検出) は **Phase 8 LLM 集約後** に必要なため非スコープ。F-L-01 / F-L-03 / F-L-04 / F-K-02 も非スコープ。Settings UI は設計書 §11 に「独立して先行実装可能」と明記されており、本 PR の粒度はそれに準拠する。

**PR 規模見積もり**: M (中規模)。新規 TS ファイル 13 本前後 + テスト 8 本前後 + 既存ファイル 2 件編集。実装行数 900〜1400 行 (テスト込み)。コミット 7 本想定。

---

### §1.1 Codex Phase 2R 反映ログ

| 反映 ID | レベル | 反映内容 | 反映先セクション |
|---|---|---|---|
| CXR2P-01 | MUST | AC-6 の repo パスを `app/api/v1/preferences/data/preferencesRepo.ts` に統一。`0_acceptance.md` 編集済 + §2 P-01 に変更理由を追記 | `0_acceptance.md` AC-6 / §2 P-01 |
| CXR2P-02 | MUST | DTO は **flat `Preference[]` を採用**。カテゴリ別グループ化はクライアント `getCategoryFromKey` で派生。設計書 §9.1 に追記する旨を §2 追加判断 I で言い切り、§3 ドキュメント変更計画に明示 | §2 追加判断 I / §3 ドキュメント |
| CXR2P-03 | MUST | 設計書 §9.1 への追記対象を箇条書きで列挙 (DTO flat、source 強制、SOFT DELETE、ソート / 200 件 limit、削除済 404)。C7 を分解 | §3 ドキュメント / §4 Step 7 |
| CXR2P-05 | MUST | route 実装方針を「`validate → auth → repo → response` + log `{requestId, userId, action}` + Response Zod schema」で §3 / §4 に明文化 | §3 route 行 / §4 Step 3 |
| CXR2P-06 | MUST | 出力 DTO Zod (`PreferenceSchema` / `PreferencesListResponseSchema`) を `schema.ts` に追加。Row→DTO 変換は repo の `mapPreference` に寄せる | §3 schema.ts / preferencesRepo.ts |
| CXR2P-08 | **BLOCKER** | テスト計画を AC 単位の表に展開し、各テストケース 1 行で検証内容を明記。route 200/400/401/404、repo owner guard 3 軸、bulk delete 成功/部分失敗、optimistic rollback、empty/error UI、decay 境界条件を全件列挙 | §3 テスト表 (AC-1〜AC-5 ごと) |
| CXR2P-09 | MUST | 一括削除 UI に `PreferenceCheckbox` / `BulkActionBar` を追加、Container state (`selectedIds: Set<string>`)、handler (`handleToggleSelect` / `handleSelectAll` / `handleBulkDelete`)、`Promise.allSettled` 方針を明示 | §3 components / §4 Step 6 |
| CXR2P-12 | MUST | PR 前検査コマンド (`git diff --stat ... -- backend/ worker/ frontend/src/features/editor` / `git grep -E "F-K-02|F-L-01|F-L-03|F-L-04"`) を §7 DoD AC-7 / AC-9 に追加 | §7 DoD |
| CXR2P-13 | MUST | §6 R-3 を書き換え。「`supabaseAdmin()` は RLS バイパスのため `.eq("user_id", userId)` + `.eq("is_deleted", false)` 付け忘れが即漏洩。repo 全メソッド必須条件、テストで他人レコード非取得/非更新/非削除を必須検証」へ | §6 R-3 / §3 テスト表 owner guard 行 |
| CXR2P-14 | MUST | `decay.ts` 仕様を厳密化 (入力 ISO 8601 timestamptz、UTC ms 換算、`Math.max(0, days)` clamp、λ=0.01、結果保証 `0 < effective <= weight`)。テストで λ=0 / days=0 / 半減期 / 負値 / 上限・下限 / TZ を全件 | §3 decay.ts 行 / §3 テスト表 AC-1 decay |
| CXR2P-16 | MUST | Step 6 を「単体 DELETE」「一括 DELETE」「失敗時 toast + refetch」の 3 サブステップに分割。`Promise.allSettled` 部分失敗時の toast 文言 + disabled 状態を計画 | §4 Step 6a / 6b / 6c |

NICE は §9 「NICE 未反映 ID 一覧」に申し送り。

---

## §2 設計判断 (1_explore.md §5 への回答)

### P-01: repo ファイル配置 — **案 A 採用**

`frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` に置く。既存全 repo (`projectsRepo.ts`、`workspaceRepo.ts`) が `app/api/v1/<resource>/data/` パターンに統一されており、`.claude/rules/nextjs_backend.md` の「DB アクセス層を分離 (data/ に集約)」も route 近傍の `data/` を指す文脈。ブリーフは `features/preferences/data/` を提案していたが、**features 配下に DB 層を置くと UI と DB 層が同 namespace で混在し責務曖昧化** を招くため不採用。

> **AC-6 変更理由 (CXR2P-01)**: `0_acceptance.md` AC-6 の旧記述 `frontend/src/features/preferences/data/preferences-repo.ts` は本決定 (P-01) と矛盾していたため、`frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` に修正済。理由: 既存 repo (`projectsRepo.ts` / `workspaceRepo.ts`) が `app/api/v1/<resource>/data/` 配置で統一されており、例外を作らない。

### P-02: ファイル命名 — **camelCase 採用**

`preferencesRepo.ts`。既存全 repo (`projectsRepo.ts`、`workspaceRepo.ts`) が camelCase で統一済み。`output-repo.ts` (kebab) は export 配下の 1 例外で全体傾向ではない。ブリーフの kebab-case 表記は不採用。

### P-03: Supabase クライアント — **案 A 採用 (`supabaseAdmin()` + `.eq("user_id", userId)`)**

既存全 route が **`supabaseAdmin()` (service_role キーで RLS バイパス) + 手動 `.eq("user_id", userId)` で所有権を担保** するパターンを採用しており、`supabaseServer()` (anon key) には JWT 検証専用の役割しか持たせていない。

> **ブリーフ §A の「RLS が効くので `user_id` 直接フィルタは不要」記述を本計画で上書きする。** `supabaseAdmin()` 経由では RLS は発火せず、認証ユーザーの分離は **アプリ層の `.eq("user_id", userId)`** で行う。`verifyBearer` で得た `userId` を必ず全クエリの WHERE に入れる二重防御を採用する (preference_profiles の RLS ポリシーは保険として有効のまま)。
> **CXR2P-13 反映**: `supabaseAdmin()` は RLS バイパスのため、`.eq("user_id", userId)` および (mutation 時は) `.eq("is_deleted", false)` の付け忘れが即漏洩リスクになる。repo の全メソッドで両条件を必須とし、テストで「他人レコード非取得/非更新/非削除」を必須検証する (§3 テスト表 / §6 R-3 参照)。

### P-04: `effective_weight` 計算位置 — **サーバ計算 (DTO に含める)**

`GET /api/v1/preferences` レスポンスの各アイテムに `effective_weight: number` を含める。理由:
- AC-1 が「effective_weight が計算済みで含まれる」と明示
- サーバ集約 (将来 Go バッチが weight 更新する) と整合
- UI で `effective_weight >= 3.0 / >= 1.5 / < 1.5` 区分ロジック (設計書 §6.3) を全コンポーネントが共有する必要があるため、API レイヤで一度計算した方が分散しない

### P-05: `decay.ts` 配置 — **`frontend/src/lib/preferences/decay.ts`**

純関数 (副作用なし、依存ゼロ、`server-only` を入れない)。理由:
- API route (`@v1/preferences/route.ts`) と将来の UI 側 (例: 楽観的更新の effective_weight 再計算) の **両方** から import 可能にする
- `features/preferences/lib/` 配下は API route から import 可能だが「UI feature から DB 層への依存」と読まれる懸念がある
- `src/lib/preferences/` 配下は「ドメイン純関数の置き場所」として責務が明快

**シグネチャと仕様 (CXR2P-14 反映)**:
```ts
export const PREFERENCE_DECAY_LAMBDA = 0.01; // 設計書 §5.2: 半減期 ≈ 69 日

export function calculateEffectiveWeight(
  weight: number,
  updatedAt: string | Date,
  now: Date = new Date(),
): number
```

**入出力規約**:
- 入力 `updatedAt`: Postgres `timestamptz` を Supabase JS が返す ISO 8601 UTC 文字列 (例 `"2026-04-23T12:34:56.789Z"`)。`Date` インスタンス直渡しも許容
- `Date` 化は `new Date(updatedAt)` で UTC ms を取得。`Date.now()` との差分 ms → days (`/ (1000 * 60 * 60 * 24)`)
- **時計戻り (`updatedAt` が未来) の場合は `days = Math.max(0, rawDays)` で clamp** → `effective = weight × exp(-λ × 0) = weight`
- λ=`PREFERENCE_DECAY_LAMBDA` (= 0.01、設計書 §5.2)
- 戻り値は `0 < effective <= weight` を保証 (days >= 0 かつ λ >= 0 なら `exp(-λ×days) ∈ (0, 1]`)
- TZ: `updatedAt` が ISO 8601 UTC ("Z" 付き) なら JS Date は OS の TZ に依存せず UTC ms を返すため安全。Supabase が `timestamptz` を `"2026-04-23 12:34:56+00"` (スペース区切り) で返すケースに備え、テストで両形式を網羅
- weight 範囲は API Zod 側で担保 (`0.1〜100.0`)、decay 側は数学的に範囲外も計算可能 (テストで上限/下限を確認)

### P-06: 未ログイン時の挙動 — **`unauthorized()` 経由 (layout 変更なし)**

`/settings/preferences` は `(authed)/settings/preferences/` 配下に配置するため、既存 `frontend/src/app/(authed)/layout.tsx` の `unauthorized()` (Next.js 公式 API、`/unauthorized` ページへ遷移) が自動適用される。新規ページ側で session check は **書かない** (二重チェックは規約違反)。

> **AC-2 の「/login リダイレクト」記述は実態と乖離していたため、本計画策定中に `0_acceptance.md` を Edit して `unauthorized()` 経由へ修正済み。** ログインページへの誘導は `/unauthorized` ページ側の責務。

### P-07: Redux スライス — **追加しない**

Settings ページ完結のため、`PreferencesContainer` の local state (`useState` + 楽観的更新) で十分。全アプリ横断の状態共有が出る段階で別 PR で Redux 化する。

### P-08: `SettingsSidebar` アイコン — **`Brain` 採用**

`lucide-react` の `Brain` を使う。`BrainCircuit` も検討したが、`Brain` の方が「学習された嗜好メモリ」の直感に近く、サイズも他項目 (`User`、`Palette`) と揃う。Sparkles は AI 全般を指すため曖昧。

### P-09: Go プロキシ — **不要 (確認済み)**

`backend/internal/**` に preference を扱う usecase / repository は存在せず、`goFetch` は呼ばない。Next.js → Supabase 直結。

### 追加判断 A: Server Component → repo 直呼び vs 内部 API fetch

**Server Component (`page.tsx`) から repo を直接呼ぶ。** ただし Server Component には `NextRequest` が来ないため、`cookies()` で `vodai_at` を取り `supabaseServer().auth.getUser()` で userId を取得してから `listPreferences(userId)` を呼ぶ。Container (`"use client"`) は楽観的更新のためだけに `fetch("/api/v1/preferences/:id", { method: "PATCH" })` を叩く。

理由:
- Server Component で fetch すると自分の API を HTTP で叩く形になり N+1 / 不要なシリアライズを生む
- 既存 `authed/layout.tsx` と同じ `cookies() → supabaseServer().auth.getUser()` パターンを踏襲できる
- TTFB が短い

**`(authed)/layout.tsx` との二重 `auth.getUser()` 呼びについての注釈**:
- layout 側は「認証ゲート (`unauthorized()` / `forbidden()`)」 が責務、page 側は「userId 取得 → repo 呼び」が責務、と役割分担する
- layout から子コンポーネントへ userId を伝播する仕組み (例: React Context、Server Action 戻り値) を本 PR では追加しない (スコープ膨張回避)
- 二度目の `getUser()` は Supabase 側のキャッシュで実コスト軽微。共通化は別 PR (M3 想定) の改善余地として §8 に記載

### 追加判断 B: shadcn accordion 追加

```
pnpm --dir frontend dlx shadcn@latest add accordion
```

Settings Page 実装前 (Step 5) に実行。`components/ui/accordion.tsx` がベンダ追加される (これは shadcn 既定の挙動で、`.claude/rules/frontend.md` の「ui/ は自由に改造可だが基本ベンダ運用」に従い直接改造はしない)。

### 追加判断 C: 新規キー (`subtitle.style` / `tempo.silence_threshold` / `tempo.filler_removal`) の扱い

- 設計書 §3.2 で **キー定義のみ** 反映済 (25e204a)
- 本 PR では Settings UI で **これらのキーを持つレコードを一覧に表示する** ことは可能 (汎用 mapper)
- **適用ロジック (例: `silence_threshold` を無音検出に使う)** は F-F-01 / F-F-02 / F-D-02 等の後続 PR で書く。本 PR で適用は **書かない**

### 追加判断 D: weight の API 上限 vs UI 上限

| 層 | 範囲 | 根拠 |
|---|---|---|
| DB (CHECK) | `> 0` | migration 00009 |
| 設計書 §5.3 | `0.1 〜 100.0` | 内部 weight 更新の上下限 |
| API Zod (`PatchPreferenceRequestSchema`) | `0.1 〜 100.0` | DB + 設計書整合。バッチ抽出経由で大きな値が来ても受ける |
| UI スライダー (Settings) | `0.1 〜 10.0` | ユーザー手動調整での UX 都合 (AC-2 準拠) |

API は広く受け、UI は狭く出す。両者の差異は `0_acceptance.md` AC-1 / AC-2 で明示済。

### 追加判断 E: PATCH の `source` 強制書き換え

リクエストボディの Zod スキーマには `source` を **含めない**。`preferencesRepo.updatePreference()` の中で常に `source: "manual"` を `updatePayload` に注入する (設計書 §3.3)。これにより「ユーザーが手動で変更したものは必ず manual」というルールが repo 層で固定される。

### 追加判断 F: 論理削除の実装と「既に削除済み → 404」の扱い

既存 `deleteProject` は HARD delete (`.delete()`) だが、preference は **SOFT delete (UPDATE)**。repo `softDeletePreference()` で以下を実行:

```sql
UPDATE preference_profiles
   SET is_deleted = true, deleted_at = now()
 WHERE id = $1 AND user_id = $2 AND is_deleted = false
 RETURNING id;
```

`is_deleted = false` を WHERE に含めることで、**既に論理削除済みのレコードは UPDATE 対象から外れ 0 行返り、route で 404 を返す**。これで AC-1 「既に論理削除済みは 404」が自然に充足される。

### 追加判断 G: 一覧 200 件上限 / ソート順

設計書 §10「1 ユーザーあたり最大 200 件」を念頭に `listPreferences()` には `.limit(200)` を入れる。order は `effective_weight` でやりたいが SQL ではできない (動的計算) ので、**`updated_at desc` + `weight desc` で取得 → JS 側で `effective_weight` 計算 → flat `Preference[]` をレスポンス**。200 件は「DB 取得上限」であり「effective_weight 後の表示上限」ではない (CXR2P-15 NICE への明示)。200 件超過は本 PR では考慮しない (200 件到達時点で Go 側のバッチが古いものを `is_deleted=true` にする想定。設計書 §5.3)。

### 追加判断 I: DTO のグループ化方針 (CXR2P-02 結論) — **flat 採用 + 設計書 §9.1 を本 PR で更新**

**結論: API レスポンスは flat `Preference[]`。カテゴリ別グループ化はクライアント (`PreferencesList.tsx`) 内で `useMemo` を使って `getCategoryFromKey()` ベースに行う。設計書 §9.1 は本 PR で「DTO は flat、grouping は表示時にクライアントで行う」旨を追記し整合させる。**

理由:
- DTO にカテゴリ階層を持たせると API レスポンス schema が階層型になり、Zod 検証が無駄に複雑化する
- カテゴリは `key` から純粋に派生可能 (`getCategoryFromKey("subtitle.font_family") === "subtitle"`)、サーバで持つ意義が薄い
- 設計書 §9.1 は「カテゴリ別グループ化、effective_weight 計算済み」と書いているが、これは「カテゴリ別に表示される」という機能的記述。DTO 形状を grouped に強制する根拠とまでは読めない
- grouped に変えると `PreferencesListResponseSchema` が `{ subtitle: Preference[]; color: Preference[]; ... }` 形式になり、新規カテゴリ追加 (例: `tempo.silence_threshold`) のたびに DTO schema 更新が必要になる。flat ならカテゴリ追加は UI 側 `PREFERENCE_CATEGORIES` enum のみで完結

DTO に **`category` フィールドは含めない**。クライアントが `getCategoryFromKey()` で導出する。これにより設計書 §6 の「key 第一階層 = カテゴリ」ルールが UI 側でも単一の関数経由で適用される。

### 追加判断 H: features と app/api の責務分離

| 配置 | 何が入る |
|---|---|
| `frontend/src/app/api/v1/preferences/schema.ts` | API DTO 型 + Request / Response Zod スキーマ (`PatchPreferenceRequestSchema` / `PreferenceSchema` / `PreferencesListResponseSchema`) |
| `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` | Supabase クエリ + `PreferenceRow` 型 + `mapPreference` (Row→DTO、effective_weight 計算) |
| `frontend/src/lib/preferences/decay.ts` | 純関数 `calculateEffectiveWeight` |
| `frontend/src/features/preferences/types.ts` | UI 表示専用型 (例: `PREFERENCE_CATEGORIES` enum、`getCategoryFromKey()` ヘルパ) |
| `frontend/src/features/preferences/components/*` | Container / Presentational コンポーネント |

API DTO (`Preference`) は features 配下から `import type { Preference } from "@v1/preferences/schema"` で参照する (既存 features と同じパターン)。

---

## §3 ファイル変更計画

### 新規 (実装)

| パス (frontend/src/ 配下) | 種別 | 概要 | AC | テストファイル |
|---|---|---|---|---|
| `app/api/v1/preferences/schema.ts` | 新規 | Zod 入力 (`PatchPreferenceRequestSchema`) + **Zod 出力 (`PreferenceSchema` / `PreferencesListResponseSchema`)** + DTO 型 (`type Preference = z.infer<typeof PreferenceSchema>`) | AC-1 | schema.test.ts |
| `app/api/v1/preferences/data/preferencesRepo.ts` | 新規 | `listPreferences` / `getPreferenceById` / `updatePreference` / `softDeletePreference` + `mapPreference` (Row→DTO、effective_weight 計算)。**全メソッドで `.eq("user_id", userId)` および `.eq("is_deleted", false)` を必須条件として付与 (CXR2P-13)** | AC-1, AC-6 | preferencesRepo.test.ts |
| `app/api/v1/preferences/route.ts` | 新規 | `GET` 一覧。処理順: **validate → auth (`getToken` → `verifyBearer`) → repo (`listPreferences(userId)`) → response (`mapPreference` 全件 + `PreferencesListResponseSchema` 型による DTO 保証)**。ログ: `{ requestId, userId, action: "preferences.list" }` (CXR2P-05) | AC-1 | route.test.ts |
| `app/api/v1/preferences/[id]/route.ts` | 新規 | `PATCH` (weight/title/content/tags 更新、source 強制 manual) と `DELETE` (soft delete、204 No Content)。各 handler は **validate (`safeParse`) → auth (`verifyBearer`) → repo → response** の薄い形。ログ: `{ requestId, userId, action: "preferences.patch"/"preferences.delete", id }` (CXR2P-05) | AC-1, AC-3 | [id]/route.test.ts |
| `lib/preferences/decay.ts` | 新規 | 純関数 `calculateEffectiveWeight(weight, updatedAt, now?)` + `PREFERENCE_DECAY_LAMBDA = 0.01`。**入力 ISO 8601 timestamptz / UTC ms 換算 / `Math.max(0, days)` clamp / 結果 `0 < effective <= weight` 保証** (CXR2P-14、詳細仕様は §2 P-05 参照) | AC-1, AC-6 | decay.test.ts |
| `features/preferences/types.ts` | 新規 | `PREFERENCE_CATEGORIES` (`["subtitle","color","tempo","audio","layout","general"]`) + `getCategoryFromKey()` + `getWeightTier()` (高/中/低) | AC-2 | types.test.ts (軽め) |
| `features/preferences/components/PreferencesContainer.tsx` | 新規 | `"use client"`。初期値は Server Component から props で受け取り、楽観的更新 + fetch を管理。**state: `items` / `selectedIds: Set<string>` / `pendingIds: Set<string>` / `isDeleteDialogOpen` / `deleteTarget: { mode: "single"; id: string } \| { mode: "bulk"; ids: string[] } \| null` / `isDeleting`**。handler: `handleWeightChange` / `handleToggleSelect` / `handleSelectAll` / `handleRequestDeleteSingle` / `handleRequestDeleteBulk` / `handleConfirmDelete` / `handleCancelDelete` (CXR2P-09) | AC-2, AC-3 | PreferencesContainer.weight.test.tsx + PreferencesContainer.delete.test.tsx |
| `features/preferences/components/PreferencesList.tsx` | 新規 | Presentational。カテゴリ別 `Accordion` で `PreferenceRow` を並べる。props のみで描画、副作用なし。useMemo でカテゴリ別グループ化 (`getCategoryFromKey`) | AC-2 | (Container test で間接カバー) |
| `features/preferences/components/PreferenceRow.tsx` | 新規 | `"use client"` (Slider/Checkbox の onChange を直接受ける)。1 行 (title / Badge / Slider 0.1〜10.0 / source アイコン / **`PreferenceCheckbox` / 削除 Button**) | AC-2, AC-3 | (Container test で間接カバー) |
| `features/preferences/components/PreferenceCheckbox.tsx` | 新規 (CXR2P-09) | shadcn `Checkbox` ラップ。props: `{ isChecked: boolean; onCheckedChange: (next: boolean) => void; ariaLabel: string }` | AC-3 | (Container test で間接カバー) |
| `features/preferences/components/BulkActionBar.tsx` | 新規 (CXR2P-09) | 上部に固定表示。`{ selectedCount: number; onSelectAll: () => void; onClearSelection: () => void; onBulkDelete: () => void; isDeleting: boolean }`。`selectedCount === 0` 時は非表示 or disabled | AC-3 | (Container test で間接カバー) |
| `features/preferences/components/PreferenceDeleteDialog.tsx` | 新規 | shadcn `Dialog` ラップ。単体 / 一括両対応。props: `{ isOpen: boolean; targetCount: number; onConfirm: () => void; onCancel: () => void; isDeleting: boolean }` | AC-3 | (Container test で間接カバー) |
| `features/preferences/components/PreferencesEmptyState.tsx` | 新規 | 空状態 UI (「まだ嗜好が学習されていません」+ 説明文 + lucide アイコン) | AC-2 | なし (静的) |
| `app/(authed)/settings/preferences/page.tsx` | 新規 | Server Component。`cookies()` で `vodai_at` 取得 → `supabaseServer().auth.getUser()` → `listPreferences(userId)` → `mapPreference` → `<PreferencesContainer initialItems={...} />` | AC-2 | なし (薄い組み立てのみ) |
| `app/(authed)/settings/preferences/layout.tsx` | 新規 | `metadata = { title: "嗜好" }` のみ | AC-2 | なし |
| `components/ui/accordion.tsx` | 新規 (vendor) | shadcn CLI で生成 (改造禁止) | AC-2 | なし |
| `components/ui/checkbox.tsx` | 新規 (vendor、既存未確認なら追加) | shadcn CLI で生成。`PreferenceCheckbox` から利用 | AC-3 | なし |

> **shadcn vendor 追加方針 (CXR2P-11 NICE 反映可)**: `components/ui/accordion.tsx` / `components/ui/checkbox.tsx` は shadcn CLI 生成物の **追加のみ**。既存 `components/ui/*` の直接改造は行わない。挙動拡張が必要な場合は `features/preferences/components/*` 側で wrapper を作る。

### 編集

| パス | 種別 | 概要 | AC | テスト |
|---|---|---|---|---|
| `components/SettingsSidebar.tsx` | 編集 | `settingsNavItems` に `{ label: "嗜好", href: "/settings/preferences", icon: Brain }` を追加。`Brain` を `lucide-react` から import | AC-2 | なし (静的) |

### ドキュメント

| パス | 種別 | 概要 | AC |
|---|---|---|---|
| `docs/plans/2026-05-25-preference-memory-foundation/0_acceptance.md` | 編集済 | AC-2 の `/login` → `unauthorized()`、AC-1 の weight 範囲注記、AC-6 の repo パス (CXR2P-01) を修正 | AC-2, AC-1, AC-6 |
| `docs/design/preference-design.md` §9.1 | 編集 (CXR2P-02 / CXR2P-03) | 以下を追記: (a) **DTO は flat `Preference[]`、カテゴリは key 第一階層から client 派生**、(b) PATCH リクエストボディに `source` 含めず、サーバ側で常に `manual` 強制、(c) DELETE は SOFT (`is_deleted=true`, `deleted_at=now()`)、レスポンス 204、(d) GET ソート `updated_at desc` + `weight desc`、`.limit(200)`、(e) 既論理削除レコードは 404、(f) effective_weight は API で計算済 (λ=0.01) | AC-4 |

### 追加テスト一覧 (AC 単位、CXR2P-08 反映)

各行 = 1 テストケース = 検証する 1 項目。表は実装時の TDD Red リストとして使う。

#### AC-1 テスト (CRUD API + decay)

##### `app/api/v1/preferences/__tests__/schema.test.ts` (Zod schema 単体)

| # | テストケース | 検証内容 |
|---|---|---|
| S-01 | `PatchPreferenceRequestSchema.parse({ weight: 0.1 })` 成功 | 下限 0.1 が受け入れられる |
| S-02 | `PatchPreferenceRequestSchema.parse({ weight: 100.0 })` 成功 | 上限 100.0 が受け入れられる |
| S-03 | `PatchPreferenceRequestSchema.parse({ weight: 0.09 })` 失敗 | 下限未満で Zod error |
| S-04 | `PatchPreferenceRequestSchema.parse({ weight: 100.01 })` 失敗 | 上限超過で Zod error |
| S-05 | `PatchPreferenceRequestSchema.parse({ source: "manual" })` 失敗 (or stripped) | リクエストボディに `source` を含めない (CXR2P-E) |
| S-06 | `PatchPreferenceRequestSchema.parse({})` 失敗 | 空 body は 400 (route 側で `Object.keys(payload).length === 0` チェック想定) |
| S-07 | `PatchPreferenceRequestSchema.parse({ title: "x", tags: ["a", "b"] })` 成功 | 部分更新が許容される |
| S-08 | `PreferenceSchema.parse({...full DTO...})` 成功 | 出力 DTO 形状が固定されている (CXR2P-06) |
| S-09 | `PreferencesListResponseSchema.parse({ items: [...] })` 成功 | 出力レスポンス形状 (flat) が固定されている (CXR2P-02) |

##### `app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts` (Supabase mock)

| # | テストケース | 検証内容 |
|---|---|---|
| R-01 | `listPreferences(userId)` 正常 | `.eq("user_id", userId)` + `.eq("is_deleted", false)` + `.order("updated_at", desc)` + `.limit(200)` が呼ばれる |
| R-02 | `listPreferences(userId)` Supabase エラー | error throw でハンドリング |
| R-03 | `listPreferences(userId)` で **他人 row が返らない** | mock で他人 `user_id` row を返しても `.eq("user_id", userId)` フィルタで除外される (CXR2P-13) |
| R-04 | `getPreferenceById(id, userId)` 正常 | `.eq("user_id", userId)` 付与 |
| R-05 | `getPreferenceById(id, userId)` 他人 id → null | 他人レコードは見えない (CXR2P-13) |
| R-06 | `getPreferenceById(id, userId)` 削除済 → null | `is_deleted=true` は除外 |
| R-07 | `updatePreference(id, userId, payload)` 正常 | `.eq("user_id", userId)` + `source: "manual"` 強制注入が確認される (E + CXR2P-13) |
| R-08 | `updatePreference(id, userId, payload)` で **他人 row は更新できない** | maybeSingle が null を返す (CXR2P-13) |
| R-09 | `updatePreference` リクエストに `source: "chat"` を渡しても payload は `source: "manual"` で上書きされる | source 強制書き換え (E) |
| R-10 | `softDeletePreference(id, userId)` 正常 | `is_deleted=true, deleted_at=now()` が SET され `.eq("user_id", userId).eq("is_deleted", false)` 条件 |
| R-11 | `softDeletePreference(id, userId)` 既削除 → null (0 行) | 二重削除で 404 を発生させる根拠 (F) |
| R-12 | `softDeletePreference(id, userId)` で **他人 row は削除できない** | maybeSingle が null (CXR2P-13) |
| R-13 | `mapPreference(row)` が `effective_weight` を含めて返す | `calculateEffectiveWeight` 経由で計算済値が DTO に乗る (P-04) |

##### `app/api/v1/preferences/__tests__/route.test.ts` (GET)

| # | テストケース | 検証内容 |
|---|---|---|
| G-01 | 200 一覧返却 | 認証成功 + repo mock 戻り → DTO で 200 |
| G-02 | 401 token 無 | `getToken` null で 401 |
| G-03 | 401 verifyBearer 失敗 | 不正 JWT で 401 |
| G-04 | 200 空配列 | repo が空配列を返した時に `{ items: [] }` で 200 |
| G-05 | ログ `{ requestId, userId, action: "preferences.list" }` が出力される | CXR2P-05 |

##### `app/api/v1/preferences/[id]/__tests__/route.test.ts` (PATCH + DELETE)

| # | テストケース | 検証内容 |
|---|---|---|
| P-01 | PATCH 200 + 更新後 DTO | 正常系。`updatePreference` 戻りを `mapPreference` で DTO 化 |
| P-02 | PATCH 401 | token 無 / verifyBearer 失敗 |
| P-03 | PATCH 400 Zod | `weight: 200` 等で `safeParse` 失敗 |
| P-04 | PATCH 400 空 body | `Object.keys(payload).length === 0` で 400 |
| P-05 | PATCH 400 bad uuid | route param が UUID でない時 |
| P-06 | PATCH 404 他人 row | repo `updatePreference` が null → 404 (CXR2P-13) |
| P-07 | PATCH 404 削除済 | repo `updatePreference` が `is_deleted=false` 条件で 0 行 → 404 (F) |
| P-08 | DELETE 204 | 正常系、空 body |
| P-09 | DELETE 401 | token 無 |
| P-10 | DELETE 404 既削除 | 二重削除 → 404 (F) |
| P-11 | DELETE 404 他人 row | repo `softDeletePreference` が null → 404 (CXR2P-13) |
| P-12 | PATCH / DELETE ログ出力 | `{ requestId, userId, action, id }` が記録される (CXR2P-05) |

##### `lib/preferences/__tests__/decay.test.ts` (純関数、CXR2P-14)

| # | テストケース | 検証内容 |
|---|---|---|
| D-01 | `days = 0` (updated_at = now) | `effective === weight` |
| D-02 | `days = 69` (半減期) | `effective ≈ weight × 0.5` (誤差 < 1%) |
| D-03 | `updated_at` 未来 (時計戻り) | `days = Math.max(0, days)` clamp → `effective === weight` |
| D-04 | `weight = 0.1` (下限) | `effective` が 0.1 を超えない |
| D-05 | `weight = 100.0` (上限) | `effective` が 100 を超えない |
| D-06 | ISO 8601 UTC "Z" 付き入力 | `"2026-04-23T00:00:00.000Z"` を正しくパース |
| D-07 | ISO 8601 "+00:00" 入力 (TZ) | `"2026-04-23 00:00:00+00"` (Supabase 形式) を正しくパース |
| D-08 | `Date` インスタンス入力 | `new Date(...)` 直渡しでも同じ結果 |
| D-09 | `λ=0` 相当 (将来拡張のため getter 注入時) | 結果が常に `weight` (本 PR では `PREFERENCE_DECAY_LAMBDA` 定数のため、`Math.exp(-0 × days) === 1` の経路を確認) |
| D-10 | `0 < effective <= weight` 保証 | 任意の有効入力で範囲を逸脱しない |

#### AC-2 テスト (Settings UI + weight 編集)

##### `features/preferences/__tests__/types.test.ts`

| # | テストケース | 検証内容 |
|---|---|---|
| T-01 | `getCategoryFromKey("subtitle.font_family") === "subtitle"` | カテゴリ派生 |
| T-02 | `getCategoryFromKey("unknown.foo") === "general"` | 未知キーは general |
| T-03 | `getCategoryFromKey("color.background") === "color"` | 全カテゴリ |
| T-04 | `getWeightTier(3.5) === "high"` | 閾値 3.0 以上 |
| T-05 | `getWeightTier(2.0) === "medium"` | 閾値 1.5〜3.0 |
| T-06 | `getWeightTier(1.0) === "low"` | 閾値 1.5 未満 |

##### `features/preferences/components/__tests__/PreferencesContainer.weight.test.tsx`

| # | テストケース | 検証内容 |
|---|---|---|
| W-01 | `initialItems = []` → 空状態 UI 表示 | `PreferencesEmptyState` がレンダーされる |
| W-02 | `initialItems = [...]` → カテゴリ別 Accordion + 各 Row | レンダリング正常 |
| W-03 | Slider onChange (0.5 → 2.0) → 楽観的更新で UI 即時反映 | `items` state が即時変更 |
| W-04 | Slider onChange → fetch PATCH 成功 → サーバ DTO で再同期 | レスポンスで `effective_weight` 更新 |
| W-05 | Slider onChange → fetch PATCH **失敗** → 元値に revert + toast.error | rollback 動作 (CXR2P-16) |
| W-06 | エラー toast 文言が「嗜好の更新に失敗しました」等で sonner 経由 | toast 表示 |

#### AC-3 テスト (F-L-02 削除フロー)

##### `features/preferences/components/__tests__/PreferencesContainer.delete.test.tsx`

| # | テストケース | 検証内容 |
|---|---|---|
| DL-01 | 単体「忘れる」ボタンクリック → Dialog 開く (`targetCount === 1`) | 確認ダイアログ表示 |
| DL-02 | Dialog 確定 → fetch DELETE 成功 → 一覧から消える + toast.success("1 件の嗜好を忘れました") | 単体削除成功 (CXR2P-16) |
| DL-03 | Dialog 確定 → fetch DELETE **失敗** → toast.error + **一覧を再フェッチ** (`fetch("/api/v1/preferences")`) | 失敗時 refetch (CXR2P-16) |
| DL-04 | Checkbox 複数選択 → `BulkActionBar` 表示 (`selectedCount` 更新) | 一括選択 UI (CXR2P-09) |
| DL-05 | 全選択ボタン → 全 items が `selectedIds` に入る | 全選択 (CXR2P-09) |
| DL-06 | `BulkActionBar` 削除ボタン → Dialog 開く (`targetCount === N`) | 一括削除確認 |
| DL-07 | 一括 Dialog 確定 → `Promise.allSettled` 全 DELETE 成功 → 全件 UI から消える + toast.success("N 件の嗜好を忘れました") | 一括成功 (CXR2P-16) |
| DL-08 | 一括 Dialog 確定 → `Promise.allSettled` **部分失敗** (一部 404 等) → toast.warn("M 件削除しました。N-M 件失敗") + 一覧 refetch | 部分失敗時挙動 (CXR2P-09, CXR2P-16) |
| DL-09 | 削除中 (`isDeleting === true`) → ボタン disabled + spinner | UI ロック (AC-3) |
| DL-10 | Dialog キャンセル → state 復帰、何も削除されない | キャンセル動作 |

#### AC-5 テスト (実行 + lint)

| # | チェック | コマンド |
|---|---|---|
| Q-01 | `pnpm --dir frontend lint` 緑 | warning 0 含む |
| Q-02 | `pnpm --dir frontend test` 緑 | 上記全ユニット / コンポーネントテスト pass |
| Q-03 | `pnpm --dir frontend build` 緑 | Server / Client Component 境界が正しい |

> Container test を 2 ファイルに分割する理由: 1 ファイルに 4 系統 (空 / 一覧 / weight / 削除) を詰めると 200〜400 行になりレビュー負荷が高い。weight 編集系と削除系で関心を分割する。共通の render ヘルパー (`renderWithProps`) はファイル間で重複させて構わない (3 箇所未満なので共通化しない)。

---

## §4 実装ステップ (TDD: Red → Green → Refactor)

各 Step に **コミット粒度マーク (`[C1]`〜`[C7]`)** を付ける。granular-commits 規約に従い 7 コミット。Step 6 は内部的に 3 サブステップに分けて TDD を進めるが、コミット粒度は §4 末尾参照。

### Step 1: Zod schema + types + decay.ts — **[C1]**

1. `app/api/v1/preferences/schema.ts` を書く (Zod 入力 + **出力 (`PreferenceSchema` / `PreferencesListResponseSchema`)** + DTO 型) (CXR2P-06)
2. `features/preferences/types.ts` を書く (`PREFERENCE_CATEGORIES`、`getCategoryFromKey`、`getWeightTier`)
3. `lib/preferences/decay.ts` を書く (純関数 + 定数 + 仕様コメント、CXR2P-14)
4. **Red**: `decay.test.ts` (D-01〜10) / `schema.test.ts` (S-01〜09) / `types.test.ts` (T-01〜06) を書いて Red 確認
5. **Green**: 実装を埋めて緑化
6. Refactor: 共有ヘルパーで重複が出れば抽出 (3 回ルール)

> コミット: `feat(preferences): ✨ Zod スキーマ・DTO 型・effective_weight 純関数を追加`

### Step 2: preferencesRepo — **[C2]**

1. `app/api/v1/preferences/data/__tests__/preferencesRepo.test.ts` を Red で書く (R-01〜13、Supabase クライアントは `vi.mock("@/lib/supabase/server")` あるいは admin client mock)
2. `preferencesRepo.ts` で `listPreferences` / `getPreferenceById` / `updatePreference` / `softDeletePreference` + `mapPreference` 実装
   - 全メソッドで `.eq("user_id", userId)` を必須付与 (CXR2P-13)
   - `listPreferences`: `.select(...).eq("user_id", userId).eq("is_deleted", false).order("updated_at", desc).limit(200)`
   - `updatePreference`: payload に `source: "manual"` を常に注入 (E)。`.eq("user_id", userId).eq("is_deleted", false)` 付与
   - `softDeletePreference`: 追加判断 F 通り `.update({ is_deleted: true, deleted_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId).eq("is_deleted", false).select("id").maybeSingle()`
3. Green 確認

> コミット: `feat(preferences): ✨ preferencesRepo に listing / soft-delete / source 強制更新を実装`

### Step 3: API Routes 3 本 — **[C3]**

1. `app/api/v1/preferences/__tests__/route.test.ts` を Red で書く (G-01〜05、projects/route.test.ts と同じ mock パターン)
2. `app/api/v1/preferences/route.ts` 実装 (GET のみ)
   - 処理順: `validate → auth → repo → response` (CXR2P-05)
   - ログ: `{ requestId, userId, action: "preferences.list", count: items.length }`
3. `app/api/v1/preferences/[id]/__tests__/route.test.ts` を Red で書く (P-01〜12)
4. `app/api/v1/preferences/[id]/route.ts` 実装
   - PATCH: param uuid 検証 → `safeParse` で 400 → 空 body で 400 → `verifyBearer` で 401 → `updatePreference` 戻り null で 404 → 成功で 200 + 更新後 DTO
   - DELETE: param uuid 検証 → `verifyBearer` で 401 → `softDeletePreference` 戻り null で 404 → 成功で 204 No Content (空 body)
   - ログ: `{ requestId, userId, action, id }`
5. Green 確認
6. `pnpm --dir frontend lint` をローカル実行して緑

> コミット: `feat(preferences): ✨ GET/PATCH/DELETE /api/v1/preferences を実装`

### Step 4: shadcn accordion + checkbox 追加 — **[C4]**

```
pnpm --dir frontend dlx shadcn@latest add accordion
pnpm --dir frontend dlx shadcn@latest add checkbox  # 既存なければ
```

`components/ui/accordion.tsx` / `components/ui/checkbox.tsx` が生成される。改造はしない (ベンダ運用)。

> コミット: `chore(ui): 🔧 shadcn Accordion / Checkbox を追加`

### Step 5: Settings Page + UI skeleton (削除フロー除く) — **[C5]**

1. `app/(authed)/settings/preferences/layout.tsx` (metadata のみ)
2. `app/(authed)/settings/preferences/page.tsx` Server Component
   - `cookies()` → `vodai_at` 取得 → `supabaseServer().auth.getUser()` → `userId`
   - `listPreferences({ userId })` → `mapPreference` で `Preference[]` に変換 → `<PreferencesContainer initialItems={items} />`
3. `features/preferences/components/PreferencesContainer.tsx` (`"use client"`)
   - props: `{ initialItems: Preference[] }`
   - state: `items` / `pendingIds` (操作中スピナー)
   - handler: `handleWeightChange(id, newWeight)` (楽観的更新 → PATCH → 失敗時 revert)
4. `features/preferences/components/PreferencesList.tsx` (Presentational): カテゴリ別グループ化 + `Accordion` ラップ
5. `features/preferences/components/PreferenceRow.tsx` (`"use client"`, Slider/Checkbox の onChange を持つため): 1 行 (title / Badge / Slider 0.1〜10.0 / source アイコン / 削除 Button)
6. `features/preferences/components/PreferencesEmptyState.tsx`
7. `PreferencesContainer.weight.test.tsx` (W-01〜06) を Red → Green

> コミット: `feat(preferences): ✨ /settings/preferences で嗜好一覧と weight 編集 UI を実装`

### Step 6: F-L-02 削除フロー — **[C6]** (内部 3 サブステップで TDD、CXR2P-16)

#### Step 6a: 単体 DELETE フロー

1. `features/preferences/components/PreferenceDeleteDialog.tsx` (shadcn `Dialog` ラップ)
   - props: `{ isOpen; targetCount; onConfirm; onCancel; isDeleting }`
2. `PreferencesContainer.tsx` に state 追加: `isDeleteDialogOpen` / `deleteTarget` / `isDeleting`
3. handler 追加:
   - `handleRequestDeleteSingle(id)`: `setDeleteTarget({ mode: "single", id })` → `setIsDeleteDialogOpen(true)`
   - `handleConfirmDelete()`: `mode === "single"` 分岐 → `fetch("/api/v1/preferences/:id", { method: "DELETE" })`
     - 成功: `setItems(prev => prev.filter(x => x.id !== id))` + `toast.success("1 件の嗜好を忘れました")`
     - 失敗: `toast.error("削除に失敗しました")` + **`fetch("/api/v1/preferences")` で一覧 refetch** → `setItems`
4. `PreferencesContainer.delete.test.tsx` の DL-01〜03, DL-09, DL-10 を Red → Green

#### Step 6b: 一括 DELETE フロー (CXR2P-09)

1. `features/preferences/components/PreferenceCheckbox.tsx` 実装
2. `features/preferences/components/BulkActionBar.tsx` 実装
3. `PreferencesContainer.tsx` に state 追加: `selectedIds: Set<string>`
4. handler 追加:
   - `handleToggleSelect(id)`: `setSelectedIds(prev => toggle(prev, id))`
   - `handleSelectAll()`: `setSelectedIds(new Set(items.map(x => x.id)))`
   - `handleClearSelection()`: `setSelectedIds(new Set())`
   - `handleRequestDeleteBulk()`: `setDeleteTarget({ mode: "bulk", ids: [...selectedIds] })` → `setIsDeleteDialogOpen(true)`
   - `handleConfirmDelete()` 拡張: `mode === "bulk"` 分岐 → `Promise.allSettled(ids.map(id => fetch(...)))`
     - 全件成功: `setItems(prev => prev.filter(x => !ids.includes(x.id)))` + `toast.success("N 件の嗜好を忘れました")` + `setSelectedIds(new Set())`
     - **部分失敗**: 成功数 M / 失敗数 N-M を toast.warn("M 件削除しました。N-M 件失敗") + **一覧 refetch** + `selectedIds` クリア
5. `PreferencesContainer.delete.test.tsx` の DL-04〜08 を Red → Green
6. boolean prop 命名を `isDeleteDialogOpen` / `isDeleting` / `isPending` で統一 (`.claude/rules/frontend.md` 準拠)

#### Step 6c: toast / disabled UI 仕上げ

1. 削除中 (`isDeleting === true`) は Dialog 内ボタンと `BulkActionBar` の削除ボタンを disabled + spinner
2. sonner toast 文言を最終確定 (`toast.success` / `toast.error` / `toast.warn` の文面)
3. `pnpm --dir frontend lint` 緑化

> コミット: `feat(preferences): ✨ F-L-02 削除フロー (単体 / 一括 / toast / rollback) を実装`

### Step 7: SettingsSidebar 編集 + 設計書追記 + lint/test/build — **[C7]** (CXR2P-03)

1. `components/SettingsSidebar.tsx` に `{ label: "嗜好", href: "/settings/preferences", icon: Brain }` を追加 (`Brain` を `lucide-react` から import)
2. `docs/design/preference-design.md` §9.1 を下記内容で更新 (CXR2P-02, CXR2P-03):
   - (a) **GET レスポンス DTO は flat `Preference[]`、カテゴリ別グループ化はクライアント側で `getCategoryFromKey` 経由**
   - (b) PATCH リクエストボディに `source` を含めず、サーバ側で常に `manual` に書き換える
   - (c) DELETE は SOFT DELETE (`is_deleted = true`、204 No Content)
   - (d) GET ソート: `updated_at desc` + `weight desc`、`.limit(200)`
   - (e) 既論理削除レコードは 404
   - (f) `effective_weight` は API で計算済 (λ = `PREFERENCE_DECAY_LAMBDA` = 0.01、半減期 ≈ 69 日)
3. **PR 前検査 (CXR2P-12)**:
   - `git diff --stat origin/master..HEAD -- backend/ worker/ frontend/src/features/editor` で差分ゼロ確認
   - `git grep -nE "F-K-02|F-L-01|F-L-03|F-L-04"` がコード追加分でゼロ確認
   - 結果を PR description に貼る
4. `pnpm --dir frontend lint` 緑化
5. `pnpm --dir frontend test` 緑化
6. `pnpm --dir frontend build` 緑化 (Server/Client Component 境界の検証)

> コミット: `feat(preferences): ✨ Settings サイドバーに嗜好ナビを追加 + 設計書 §9.1 を実装に整合`

---

## §5 トレードオフ / 採用しなかった選択肢

### サーバ計算 effective_weight (採用) vs クライアント計算 (不採用)

- **採用理由**: AC-1 明示 + UI ロジック (高/中/低 区分) を分散しない + 将来 Go バッチ移管時にロジック単一化
- **不採用案のメリット**: 楽観的更新時に `updated_at` が変わるためフロントで再計算したくなる
- **緩和策**: `decay.ts` を `src/lib/preferences/` に置くことで、UI 側でも `import { calculateEffectiveWeight }` できる (PATCH 成功後に `updated_at` を新値に差し替えてフロントで再計算可能)

### repo を `app/api/v1/preferences/data/` 配置 (採用) vs `features/preferences/data/` (不採用)

- **採用理由**: 既存 5 件の repo が全て `app/api/v1/<resource>/data/<name>Repo.ts` に統一。例外を作らない
- **不採用案のメリット**: UI feature と一緒に namespace される
- **不採用案のデメリット**: features 配下に Supabase クエリが入ると「UI feature が DB 層に依存」と読まれ責務逆転。フロントエンドルール「UI とドメインを混ぜない」に抵触

### DTO 形状 flat (採用) vs grouped (不採用)

- **採用理由 (CXR2P-02)**: Zod schema 単純化 / カテゴリ追加時の DTO 不変 / UI 側で `getCategoryFromKey` という単一ヘルパで派生可能
- **不採用案のメリット**: API レスポンスを見ただけでカテゴリ階層が把握できる
- **不採用案のデメリット**: 新規カテゴリ追加 (例: `tempo.silence_threshold`) のたびに `PreferencesListResponseSchema` の更新が必要、設計書とコードの同期コスト増
- **対処**: 設計書 §9.1 を本 PR で「flat + client 派生」明記に更新 (CXR2P-03)

### F-L-02 の LLM 経路 (チャットからの削除意図検出) を本 PR で書かない

- Phase 8 LLM 集約 (会話理解 LLM) が前提。Go backend の `internal/usecase/chat` 配下に「削除意図検出 → preferences API 叩く」ロジックが必要
- 本 PR は Frontend スコープ + CRUD のみ。後続 `/team` パイプライン (F-K-02 と同じ run) で実装する想定

### 新規キー (`subtitle.style` / `tempo.silence_threshold` / `tempo.filler_removal`) の適用ロジックを書かない

- 適用先 (F-D-02 / F-D-03 のテロップ生成、F-F-01 の無音圧縮、F-F-02 のフィラー削除) が本 PR スコープ外
- 設計書 §3.2 のキー定義のみで preference UI 一覧には自動で出る (`getCategoryFromKey` が `subtitle.*` / `tempo.*` を拾うため)
- 「キー追加」と「適用ロジック」を **同一 PR にしない** ことで PR の責務を絞り、レビュアビリティを保つ

### Redux スライス追加を見送り

- Settings ページ単独で完結。weight 変更を他ページに伝播するニーズが現状ゼロ
- 将来必要になれば後追いで `preferencesSlice` 化できる (UI コンポーネント API は破壊しない)

---

## §6 リスク / 未決事項

### R-1: shadcn CLI のオフライン動作

`pnpm dlx shadcn@latest add accordion` がオフライン環境で失敗する可能性。
**緩和**: 開発環境に常時インターネット接続前提。失敗時は `frontend/src/components/ui/accordion.tsx` を Radix UI Accordion からハンドコードで起こす fallback (shadcn 公式テンプレートをコピペ)。

### R-2: Phase 3 / 3R / 4 / 5 を 1 セッションで完走できるか

PR 規模 M + 並列 reviewer 多段で、コンテキスト限界が懸念。
**緩和**: 計画段階で BLOCKER を生まないよう設計判断を全件明示 (本ドキュメント §2)。Phase 3 で `at-implementer` が迷う余地を減らす。

### R-3: RLS バイパス + owner guard 必須化 (CXR2P-13 反映)

`supabaseAdmin()` は service_role キーで **RLS をバイパス** する。これは `supabase_server()` の anon key 経由クエリでは JWT 検証が完全に通らない既存実装事情に起因する選択だが、**RLS をバイパスする以上、`.eq("user_id", userId)` および `.eq("is_deleted", false)` の付け忘れが即データ漏洩・他人レコード更新・他人レコード削除に直結する**。

本 PR では以下で多層防御する:
1. **repo 全メソッドで両条件を必須**: `listPreferences` / `getPreferenceById` / `updatePreference` / `softDeletePreference` の全 SQL に `.eq("user_id", userId)` を必ず付け、mutation 系には `.eq("is_deleted", false)` も付ける
2. **テストで強制検証**: §3 テスト表 R-03, R-05, R-08, R-12 で「他人 row が見えない / 更新できない / 削除できない」を必須テスト。route テストでも P-06, P-11 で 404 を確認
3. **設計書 RLS ポリシー (保険)**: migration 00009 の RLS は無効化せず保険として残す。仮に repo の owner guard が漏れても、anon key 経由のクエリでは弾かれる

「supabaseAdmin() で RLS バイパスなので問題なし」という表現は本計画では用いない。

### R-4: 200 件上限を超えるユーザーが現れた場合

設計書 §10 で「200 件上限」と決まっているが、Go 側のバッチ抽出が未実装な現状では実際に 200 件超過する経路がない (手動 INSERT は本 PR スコープ外、`source=chat` のバッチも未実装)。本 PR では `.limit(200)` を入れるのみで「超過時の挙動」は後続 PR で対応。**200 件は「DB 取得上限」であり、`effective_weight` 後の表示上限ではない** (CXR2P-15 NICE 明示)。

### R-5: lint 違反候補チェックリスト

`.claude/rules/frontend.md` の規約と照合:

| 項目 | 対応 |
|---|---|
| Server Component デフォルト | `page.tsx` / `layout.tsx` は `"use client"` を **付けない** |
| `"use client"` 必要箇所 | `PreferencesContainer.tsx` (useState + fetch) / `PreferenceDeleteDialog.tsx` (Dialog) / `PreferenceRow.tsx` (Slider onChange、Checkbox onChange) / `PreferenceCheckbox.tsx` / `BulkActionBar.tsx` (onClick) |
| boolean prop 命名 | `isOpen` / `isDeleting` / `isPending` / `canDelete` / `isChecked` で統一。`open` / `loading` 単体は禁止 |
| コールバック命名 | `onConfirm` / `onCancel` / `onDelete` / `onWeightChange` / `onOpenChange` / `onCheckedChange` / `onSelectAll` / `onBulkDelete` |
| 曖昧 prop 名 | `data` / `info` / `obj` 禁止。`items` / `preference` / `targetCount` / `selectedCount` で具体化 |
| 派生 state | `categorizedItems` は `useMemo` で派生 (`useState` にしない) |
| index key | `Accordion` の `value` は `category`、Row の `key` は `preference.id` |
| shadcn 改造 | `components/ui/accordion.tsx` / `components/ui/checkbox.tsx` は直接編集しない。挙動変えたい時は wrapper を作る |
| 文字サイズ | text-base 優先 (`text-sm` は補足情報のみ) |

### R-6: `decay.ts` の境界条件 (CXR2P-14 詳細仕様 §2 P-05 参照)

- `updated_at` が未来 (時計ずれ) のとき `days < 0` で `exp(-λ × neg) > 1` になる可能性 → `Math.max(0, days)` でクランプ
- 結果が `weight` を超えないよう min(weight, calculated) を **取らない** (設計書 §5.2 は単に `weight × exp(-λ × days)` なので、days=0 のとき結果 = weight。問題なし)
- TZ 安全性: Supabase の `timestamptz` 返値は "+00:00" 付き ISO 8601 (or "Z")。JS `new Date(iso)` は両形式を UTC として正しくパースする
- テストで明示確認 (D-01〜10)

### R-7: API テストの `vi.mock` パスエイリアス

`vi.mock("@v1/preferences/data/preferencesRepo", ...)` で `@v1` エイリアスが Vitest 設定で解決される (確認済: `vitest.config.ts` の `alias: { "@v1": ... }`)。projects テストと同じパターンで動く。

### R-8: `subtitle.style` 値 `"tiktok"` 等のレンダリング

UI は `value` を `JSON.stringify` して `<code>` で表示する素朴な方式に留める。**「キー別の専用エディタ」は本 PR で書かない** (F-L-03 / F-L-04 の責務)。

---

## §7 Definition of Done

`0_acceptance.md` の各 AC を以下で充足する。

| AC | 充足箇所 (実装) | 充足テスト |
|---|---|---|
| AC-1: CRUD API 3 本 | `app/api/v1/preferences/route.ts` (GET) + `[id]/route.ts` (PATCH / DELETE) + `preferencesRepo.ts` + `decay.ts` | `schema.test.ts` (S-01〜09) / `preferencesRepo.test.ts` (R-01〜13) / `route.test.ts` (G-01〜05) / `[id]/route.test.ts` (P-01〜12) / `decay.test.ts` (D-01〜10) |
| AC-2: Settings UI | `app/(authed)/settings/preferences/page.tsx` + `PreferencesContainer.tsx` + `PreferencesList.tsx` + `PreferenceRow.tsx` + `PreferencesEmptyState.tsx` + `accordion.tsx` | `types.test.ts` (T-01〜06) / `PreferencesContainer.weight.test.tsx` (W-01〜06) |
| AC-3: F-L-02 削除フロー | `PreferenceDeleteDialog.tsx` + `PreferenceCheckbox.tsx` + `BulkActionBar.tsx` + `PreferencesContainer.tsx` の削除ハンドラ + sonner toast | `PreferencesContainer.delete.test.tsx` (DL-01〜10) |
| AC-4: 設計書整合 | `docs/design/preference-design.md` §9.1 の追記 (flat DTO / source 強制 / SOFT DELETE / ソート / 200 件 / 既削除 404 / λ=0.01) | (レビュー時に doc-auditor が突合) |
| AC-5: テスト | 上記全テスト | `pnpm --dir frontend lint && pnpm --dir frontend test && pnpm --dir frontend build` がすべて緑 (Q-01〜03) |
| AC-6: 層責務 | repo 層を `app/api/v1/preferences/data/preferencesRepo.ts` に分離 (CXR2P-01) + route は validate→auth→repo→response の薄い形 + `decay.ts` 純関数 | コード構造 (レビューで確認) + repo test R-03/05/08/12 で owner guard 検証 |
| AC-7: スコープ遵守 (CXR2P-12) | F-L-01 / F-L-03 / F-L-04 / F-K-02 のコード未追加 + Go backend / Python worker 触らず + LLM 削除意図検出未実装 | **PR 前検査コマンド**: <br>`git diff --stat origin/master..HEAD -- backend/ worker/ frontend/src/features/editor` 差分ゼロ <br>`git grep -nE "F-K-02\|F-L-01\|F-L-03\|F-L-04" -- frontend/src` がドキュメント以外でヒットゼロ <br>結果を PR description に貼る |
| AC-8: コミット粒度 + gitmoji | §4 で 7 コミット (C1〜C7) に分割。全コミットメッセージ案を §4 に記載 (gitmoji 含) | コミット履歴 (レビューで確認) |
| AC-9: PR 説明 | PR 作成時に `5_final.md` で生成される PR description テンプレートに以下を含める: 嗜好メモリ Phase 9 + F-L-02 のみ実装した旨 / 非スコープ機能 / `abb1731` / `25e204a` の出自注記 / **AC-7 検査結果 (CXR2P-12)** / lint / test / build pass | PR レビュー時に確認 |

**最終 Gate**: 全 AC ✅ + Opus/Codex 二票レビュー BLOCKER 0 + `pnpm --dir frontend lint` / `test` / `build` すべて緑 + AC-7 検査コマンド両方とも結果クリーン。

---

## §8 補足 (依頼範囲外の改善余地)

- **Go backend の preference 統合**: 嗜好バッチ抽出 (cron / goroutine timer)、採用/却下から weight 更新、システムプロンプト注入。設計書 §4〜§6。本 PR スコープ外
- **F-L-01 (嗜好順プリセット並び替え)**: preference を使ったプリセット並び替え。後続 PR
- **F-L-03 (嗜好インジケータ)**: エディタパネル内の「学習中の嗜好」表示。後続 PR
- **F-L-04 (自動ドラフト)**: 嗜好だけでドラフト動画生成。Phase 8 LLM 集約後
- **F-K-02 (やり直し + 暗黙却下)**: timeline-history × Undo 検出 → preference weight 減算。Phase 8 + Go backend
- **手動 INSERT UI**: Settings から「新規嗜好を追加」する UI。今は LLM バッチ抽出経由のみ想定。手動 INSERT が必要なユースケースが出れば別 PR で
- **嗜好エクスポート/インポート**: 設計書 §12 未決事項。本 PR スコープ外
- **(authed)/layout.tsx と page.tsx の二重 `auth.getUser()` 統合**: 別 PR (M3 想定)

---

## §9 NICE 未反映 ID 一覧

下記 Codex NICE 指摘は本 PR では非反映。`5_final.md` の「未反映 NICE」へ申し送り。

| ID | レベル | 概要 | 非反映理由 |
|---|---|---|---|
| CXR2P-04 | NICE | 一覧ソート仕様 (`updated_at desc + weight desc`) を設計書に明記 | §2 追加判断 G で計画書側に明記済。設計書 §9.1 追記 (CXR2P-03) にもソート順を含めるため、結果的に解消されるが、NICE として明示的に申し送り |
| CXR2P-07 | NICE | "use client" を Container 集約か個別付与かを明文化 | §3 components 表 + §6 R-5 で `"use client"` 付与対象を明示 (Row / Checkbox / BulkActionBar / Dialog / Container は client、List / EmptyState / page / layout は server)。Container 集約 + Row も client という二段構えで規約整合 |
| CXR2P-10 | NICE | `SettingsSidebar` 編集を C5 に統合 (C7 から分離) | コミット粒度判断。サイドバーは「ナビ追加」で削除フロー (C6) より後に置く方が PR レビューしやすいため C7 に残す。粒度違反ではない |
| CXR2P-11 | NICE | shadcn 追加は直接改造なしと明記 | §3 注釈で明記済 (shadcn vendor 追加方針) |
| CXR2P-15 | NICE | 200 件 limit の解釈 (取得上限 vs 表示上限) を明記 | §2 追加判断 G + §6 R-4 で「DB 取得上限」と明示済 |
| CXR2P-17 | NICE | 1 セッション完走負荷の懸念 (実装順の調整) | §4 実装順は API+repo+tests を先に Step1〜3 で完了 → UI Step5 → 削除 Step6 → 仕上げ Step7、と既に Codex 推奨に沿った順序。Step 4 (shadcn 追加) は Step 5 直前で必要 (UI 実装に accordion/checkbox が要る) ため独立コミット維持 |
