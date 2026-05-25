# 実装メモ

## 変更ファイル

### 新規作成

- `frontend/src/app/api/v1/preferences/schema.ts` — Zod 入力/出力スキーマ + DTO 型
- `frontend/src/app/api/v1/preferences/route.ts` — GET /api/v1/preferences
- `frontend/src/app/api/v1/preferences/[id]/route.ts` — PATCH + DELETE /api/v1/preferences/:id
- `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` — Supabase クエリ層
- `frontend/src/lib/preferences/decay.ts` — 純関数 `calculateEffectiveWeight`
- `frontend/src/features/preferences/types.ts` — UI 向け型 (`PREFERENCE_CATEGORIES`, `getCategoryFromKey`, `getWeightTier`)
- `frontend/src/features/preferences/components/PreferencesContainer.tsx` — "use client" メインコンテナ
- `frontend/src/features/preferences/components/PreferencesList.tsx` — "use client" カテゴリ別 Accordion 一覧
- `frontend/src/features/preferences/components/PreferenceRow.tsx` — "use client" 1 行コンポーネント
- `frontend/src/features/preferences/components/PreferenceCheckbox.tsx` — "use client" Checkbox ラッパー
- `frontend/src/features/preferences/components/BulkActionBar.tsx` — "use client" 一括操作バー
- `frontend/src/features/preferences/components/PreferenceDeleteDialog.tsx` — "use client" 削除確認ダイアログ
- `frontend/src/features/preferences/components/PreferencesEmptyState.tsx` — 空状態 UI (Server Component)
- `frontend/src/app/(authed)/settings/preferences/page.tsx` — Server Component ページ
- `frontend/src/app/(authed)/settings/preferences/layout.tsx` — metadata のみ
- `frontend/src/components/ui/accordion.tsx` — shadcn CLI で追加 (vendor)

### 編集

- `frontend/src/components/SettingsSidebar.tsx` — `settingsNavItems` に `{ label: "嗜好", href: "/settings/preferences", icon: Brain }` を追加
- `docs/plans/2026-05-25-preference-memory-foundation/3_contract.md` — 型/シグネチャ先出し (新規)

## ステップ別ログ

### Step 1: schema.ts / types.ts / decay.ts

- 採用した実装: 計画通り
- 計画との差分:
  - `schema.ts` の `PatchPreferenceRequestSchema` に `.strict()` を適用せず、フィールドで `source` を含まない形 (Zod の `.object({...})` でキーを明示的に列挙し、不要フィールドを無視する形)
  - `PreferenceSchema` に `evidence: z.unknown()` を採用 (設計書の jsonb フィールドに対応)

### Step 2: preferencesRepo.ts

- 採用した実装: 計画通り
- 計画との差分:
  - `listPreferences` の戻り値型キャストで tsc が `GenericStringError[]` と推論する問題が発生 → `as unknown as PreferenceRow[]` でダブルキャストにより解消

### Step 3: API Routes

- 採用した実装: 計画通り (`validate → auth → repo → response` の薄い形)
- 計画との差分:
  - PATCH route で id UUID バリデーションを auth の前に実施 (400 を先に返すことで auth 不要なケースを早期排除)

### Step 4: shadcn accordion 追加

- `pnpm --dir frontend dlx shadcn@latest add accordion --yes` を `frontend/` ディレクトリから実行
- checkbox は既存 (`components/ui/checkbox.tsx`) だったため追加不要

### Step 5: Settings Page + UI components

- 採用した実装: 計画通り
- 計画との差分:
  - `page.tsx` で accessToken なし / userId なし の場合も `unauthorized()` を呼ばずに `PreferencesContainer initialItems={[]}` を返す実装にした。理由: `(authed)/layout.tsx` がゲート責務を担っており、page.tsx での二重チェックは不要。layout が通過させた場合は accessToken が存在するはずだが、型的な null 処理として空リストを返すフォールバックを設けた
  - `PreferencesContainer` の `selectedIds` / `pendingIds` の `useState` 初期化を lazy 初期化 (`() => new Set()`) に変更 (ESLint `react/prefer-use-state-lazy-initialization` 警告への対応)

### Step 6: F-L-02 削除フロー

- 採用した実装: 計画通り (6a 単体 / 6b 一括 / 6c toast 仕上げ)
- 計画との差分: なし

### Step 7: SettingsSidebar + 設計書追記 + lint/test/build

- `SettingsSidebar.tsx` に `Brain` icon + `/settings/preferences` を追加: 完了
- 設計書 `docs/design/preference-design.md` §9.1 追記: at-doc-writer 担当のため本実装では行わない
- PR 前検査コマンド: Phase 5 (最終確認) のタイミングで実施

## lint / tsc 実行結果

### プロダクションコード (私の実装担当ファイル)

`pnpm --dir frontend exec eslint --fix <実装ファイル一覧>` → **エラー 0、警告 0**

`pnpm --dir frontend exec tsc --noEmit` で私の実装ファイルに関するエラー → **エラー 0**

### lint 全体実行結果

`pnpm --dir frontend lint` → exit code 1 (at-tester が書いたテストファイルのエラー 5 件)

エラー内訳 (すべて at-tester の担当ファイル):
- `preferencesRepo.test.ts`: unused vars (`makeSupabaseChain`, `makeChain`, `updateFn`) — Red テストとして未完成状態のため
- `PreferencesContainer.delete.test.tsx`: `style/max-statements-per-line` — テスト記述スタイルの問題

### tsc 全体実行結果

`pnpm --dir frontend exec tsc --noEmit` → exit code 2 (at-tester が書いたテストファイルのエラーのみ)

エラー内訳 (すべて at-tester の担当ファイル):
- `route.test.ts` 系: `AppResponse` のモックの型引数エラー (at-tester のモック実装問題)
- `PreferencesContainer.*.test.tsx`: `toBeInTheDocument` 型未定義 → vitest `setupFiles` に `@testing-library/jest-dom` が未追加のため (at-tester の vitest 設定問題)

## BLOCKER 修正ログ (コンテキスト再開後)

### BLOCKER 1 修正: DELETE 204 の body 除去

- `[id]/route.ts` に `import { NextResponse } from "next/server"` を追加
- DELETE 成功レスポンスを `AppResponse(null, { status: 204 }, ...)` から `log(new NextResponse(null, { status: 204 }), ...)` に変更
- ESLint 自動修正で `NextResponse` の import 行が上部に移動されたが意味は同一

### BLOCKER 2 修正: page.tsx の session check 除去

- `accessToken` / `userId` の null ガードを撤去
- `cookieStore.get("vodai_at")!.value` と `data.user!.id` の非 null アサーション形式に変更
- `(authed)/layout.tsx` の `unauthorized()` に session gate 責務を完全委譲
- 計画 P-06 に準拠

## 最終検証結果

### tsc 全体

```
pnpm exec tsc --noEmit → exit code 0 (エラー 0)
```

### lint 全体

```
pnpm run lint → exit code 1
エラー 5 件: すべて at-tester のテストファイル
  - preferencesRepo.test.ts: unused-imports/no-unused-vars × 3
  - PreferencesContainer.delete.test.tsx: style/max-statements-per-line × 1
私の実装ファイル (production code) のエラー: 0
```

## 補足・計画への申し送り (Phase 3R レビューで判断願う)

### 申し送り 1: テストファイルの lint エラー

at-tester のテストファイルが以下の問題を抱えています (tsc は修正済み):
1. **ESLint**: `unused-imports/no-unused-vars` — テスト内のモックヘルパー関数が未使用
2. **ESLint**: `style/max-statements-per-line` — 1 行に複数文

対処案: at-tester 担当ファイルのため at-tester の修正領域。

---

## Phase 3R 反映ログ

### M1: Slider レース修正 (Opus 3I-OP-01 + Codex CXR3I-04)

- 対象: `frontend/src/features/preferences/components/PreferenceRow.tsx`
- 修正概要: `useState<number | null>(null)` の `draftWeight` ローカル state を追加。`onValueChange` は `setDraftWeight(value)` のみ実行しAPI呼び出しなし。`onValueCommit` で `setDraftWeight(null)` + `onWeightChange(value)` を呼び出すことで drag 終了時のみ PATCH 発火。`displayWeight` で表示値を制御 (drag 中は draft、それ以外は `Math.min(item.weight, 10.0)`)。
- Container 側の `handleWeightChange` は呼び出し回数が commit 時 1 回になるため追加変更なし。

### M2: page.tsx 非 null アサーション (Opus 3I-OP-02)

- 対象: `frontend/src/app/(authed)/layout.tsx`
- 修正概要: `const { error } = ...` を `const { data, error } = ...` に変更し、`if (error)` を `if (error || !data.user)` に変更。型上 `user === null` の経路を `forbidden()` でブロック。page.tsx の `!` アサーションはそのまま維持。

### M3: 出力 DTO Zod parse 省略 (Opus 3I-OP-03 + Codex CXR3I-03)

- 対象: `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts`
- 修正概要: `mapPreference` 内で明示的なフィールド列挙から `PreferenceSchema.parse({ ...row, effective_weight: ... })` に変更。`row.source as Preference["source"]` キャストを除去し、parse で source の enum 検証を行うことで型保証を強化。`PreferenceSchema` を import に追加。

### M4: content 上限が設計書と乖離 (Codex CXR3I-01)

- 対象: `frontend/src/app/api/v1/preferences/schema.ts`
- 修正概要: `PatchPreferenceRequestSchema` の content バリデーションを `.max(5000, ...)` から `.max(1000, "content は 1000 文字以内です")` に変更。`preference-design.md §10` の 1000 文字上限に準拠。

### M5: key フィールドの null 安全性 (Codex CXR3I-02)

- 対象 (3 ファイル):
  - `frontend/src/app/api/v1/preferences/schema.ts`: `PreferenceSchema.key` を `z.string()` → `z.string().nullable()`
  - `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts`: `PreferenceRow.key` を `string` → `string | null`
  - `frontend/src/features/preferences/types.ts`: `getCategoryFromKey(key: string)` → `(key: string | null)` に変更し、`if (!key) return "general"` のフォールバックを追加
- 修正概要: DB が `key text NULL` であるため、null 値が返った場合に `getCategoryFromKey` で実行時エラーが発生していた問題を解消。null は "general" カテゴリに分類。

### M6: PreferencesList のエラー UI (テスト BLOCKER 起因)

- 対象: `frontend/src/features/preferences/components/PreferencesContainer.tsx`
- 修正概要: `useState<string | null>(null)` の `errorMessage` state を追加。`refetchItems` の `!res.ok` / catch ブロックで `setErrorMessage("読み込みに失敗しました")` を設定し、成功時は `setErrorMessage(null)` でリセット。描画部分で `errorMessage !== null` 時に「読み込みに失敗しました」テキスト + 「再試行」Button (variant="outline") を表示。`Button` を import に追加。

### Phase 3R lint/tsc 検証結果

- `pnpm --dir frontend exec tsc --noEmit` → **出力なし / エラー 0**
- `pnpm --dir frontend lint` → exit code 1 (at-tester 担当テストファイルのエラー 2 件のみ):
  - `preferencesRepo.test.ts:180`: `unused-imports/no-unused-vars` (updateFn)
  - `PreferencesContainer.delete.test.tsx:315`: `style/max-statements-per-line`
  - 私の実装ファイルのエラー: **0 件**

### NICE 未反映について

NICE 8 件 (3I-OP-04〜3I-OP-08 / CXR3I-05〜CXR3I-07) は今回反映しない。
主な理由: 実害なし、または at-tester / at-doc-writer の担当領域に近い修正。後続 PR で対応を検討。
