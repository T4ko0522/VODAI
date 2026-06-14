# コントラクト

## 型 / インタフェース

### `frontend/src/app/api/v1/preferences/schema.ts`

```ts
// Zod スキーマ
export const PatchPreferenceRequestSchema: z.ZodObject<...>
// フィールド: weight (0.1~100.0, optional), title (string, optional),
//             content (string, optional), tags (string[], optional)
// source は含めない (repo 層で manual 強制)

export const PreferenceSchema: z.ZodObject<...>
// フィールド: id, user_id, scope, project_id, title, content, tags, key,
//             value, weight, source, evidence, is_deleted, created_at,
//             updated_at, deleted_at, effective_weight

export const PreferencesListResponseSchema: z.ZodObject<...>
// フィールド: items: PreferenceSchema[]

// 型エイリアス
export type PatchPreferenceRequest = z.infer<typeof PatchPreferenceRequestSchema>
export type Preference = z.infer<typeof PreferenceSchema>
export type PreferencesListResponse = z.infer<typeof PreferencesListResponseSchema>
```

### `frontend/src/features/preferences/types.ts`

```ts
export const PREFERENCE_CATEGORIES: readonly string[]
// ["subtitle", "color", "tempo", "audio", "layout", "general"]

export type PreferenceCategory = typeof PREFERENCE_CATEGORIES[number]

export type WeightTier = "high" | "medium" | "low"

export function getCategoryFromKey(key: string): PreferenceCategory
// key の第一階層 ("subtitle.font_family" → "subtitle")
// 未知カテゴリは "general" フォールバック

export function getWeightTier(effectiveWeight: number): WeightTier
// >= 3.0 → "high", >= 1.5 → "medium", < 1.5 → "low"
```

### `frontend/src/lib/preferences/decay.ts`

```ts
export const PREFERENCE_DECAY_LAMBDA = 0.01

export function calculateEffectiveWeight(
  weight: number,
  updatedAt: string | Date,
  now?: Date,
): number
// 戻り値: 0 < result <= weight
// days = Math.max(0, (now - updatedAt) / ms_per_day)
// result = weight * Math.exp(-PREFERENCE_DECAY_LAMBDA * days)
```

### `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts`

```ts
export type PreferenceRow = {
  id: string
  user_id: string
  scope: string
  project_id: string | null
  title: string
  content: string
  tags: string[]
  key: string
  value: unknown
  weight: number
  source: string
  evidence: unknown
  is_deleted: boolean
  created_at: string
  updated_at: string
  deleted_at: string | null
}

export type PreferenceUpdateInput = {
  weight?: number
  title?: string
  content?: string
  tags?: string[]
}

export function mapPreference(row: PreferenceRow, now?: Date): Preference
// Row → DTO 変換 + calculateEffectiveWeight 適用

export async function listPreferences(userId: string): Promise<PreferenceRow[]>
// .eq("user_id", userId).eq("is_deleted", false).order("updated_at", desc).order("weight", desc).limit(200)

export async function getPreferenceById(id: string, userId: string): Promise<PreferenceRow | null>
// .eq("id", id).eq("user_id", userId).eq("is_deleted", false).maybeSingle()

export async function updatePreference(
  id: string,
  userId: string,
  payload: PreferenceUpdateInput,
): Promise<PreferenceRow | null>
// payload に source: "manual" を強制注入
// .eq("id", id).eq("user_id", userId).eq("is_deleted", false)

export async function softDeletePreference(
  id: string,
  userId: string,
): Promise<{ id: string } | null>
// UPDATE SET is_deleted=true, deleted_at=now()
// .eq("id", id).eq("user_id", userId).eq("is_deleted", false)
// 戻り値 null → route で 404
```

## 関数シグネチャ

### API Routes

```ts
// GET /api/v1/preferences
export async function GET(request: NextRequest): Promise<NextResponse>
// validate (なし) → auth → listPreferences(userId) → mapPreference 全件 → 200 { items }

// PATCH /api/v1/preferences/[id]
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse>
// validate (uuid check + safeParse + 空 body 400) → auth → updatePreference → mapPreference → 200 { item }
// updatePreference が null → 404

// DELETE /api/v1/preferences/[id]
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse>
// validate (uuid check) → auth → softDeletePreference → 204 No Content
// softDeletePreference が null → 404
```

### UI コンポーネント

```ts
// PreferencesContainer.tsx ("use client")
type Props = { initialItems: Preference[] }
// state: items, selectedIds: Set<string>, pendingIds: Set<string>,
//        deleteTarget: { mode: "single"; id: string } | { mode: "bulk"; ids: string[] } | null,
//        isDeleteDialogOpen: boolean, isDeleting: boolean

// PreferencesList.tsx (Presentational)
type Props = {
  items: Preference[]
  pendingIds: Set<string>
  selectedIds: Set<string>
  onWeightChange: (id: string, weight: number) => void
  onToggleSelect: (id: string) => void
  onRequestDelete: (id: string) => void
}

// PreferenceRow.tsx ("use client")
type Props = {
  item: Preference
  isPending: boolean
  isChecked: boolean
  onWeightChange: (weight: number) => void
  onToggleSelect: (next: boolean) => void
  onRequestDelete: () => void
}

// PreferenceDeleteDialog.tsx
type Props = {
  isOpen: boolean
  targetCount: number
  isDeleting: boolean
  onConfirm: () => void
  onCancel: () => void
}

// BulkActionBar.tsx
type Props = {
  selectedCount: number
  isDeleting: boolean
  onSelectAll: () => void
  onClearSelection: () => void
  onBulkDelete: () => void
}

// PreferenceCheckbox.tsx
type Props = {
  isChecked: boolean
  onCheckedChange: (next: boolean) => void
  ariaLabel: string
}
```

## エラー型

- `ErrResp.parse({ code: 401, message: "Unauthorized" })` — 未認証
- `ErrResp.parse({ code: 400, message: "..." })` — Zod バリデーション失敗 / 空 body / 不正 UUID
- `ErrResp.parse({ code: 404, message: "Not Found" })` — 他人 row / 論理削除済 / 存在しない id
- `ErrResp.parse({ code: 500, message: "Internal Server Error" })` — repo 内部エラー

## 入出力契約

### GET /api/v1/preferences
- 入力: なし (クエリパラメータなし)
- 出力: `{ items: Preference[] }` (200)
- 副作用: なし

### PATCH /api/v1/preferences/:id
- 入力: JSON body `{ weight?, title?, content?, tags? }`
- 制約: `source` を body に含めない。空 body は 400
- 出力: `{ item: Preference }` (200) / エラー (400/401/404/500)
- 副作用: DB `preference_profiles` 更新 + `source = "manual"` 強制

### DELETE /api/v1/preferences/:id
- 入力: なし
- 出力: 204 No Content / エラー (401/404/500)
- 副作用: DB `is_deleted = true`, `deleted_at = now()` のソフトデリート
