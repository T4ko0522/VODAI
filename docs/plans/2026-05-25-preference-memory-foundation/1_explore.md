# 探索結果

## §1 サマリ

`preference_profiles` テーブル (migration 00009) と `chat_messages.metadata` 列 (migration 00019) はすでに整備済み。アプリケーション層 (backend Go / frontend) に preference を扱うコードは**皆無**。

Settings ページ (`/settings/*`) は既存 Layout + Sidebar が整備されており、`/settings/preferences` を追加するだけで即座に連携できる。shadcn/ui は `Accordion` だけが未インストール。

Next.js API Routes の典型パターン (validate → auth → repo → response) は既存ルートで確立されており、preference CRUD もこの形に揃える。ただしブリーフと既存パターンに複数の設計乖離があり、§5 で planner 判断が必要。

---

## §2 既存資産マップ

### 1. 既存 Next.js API Route 典型パターン

**2 系統の API スタイルが混在**:

| スタイル | 代表例 | 用途 |
|--------|--------|------|
| 直接 Supabase (`supabaseAdmin`) | `profile/route.ts:57`、`projects/route.ts:93` | テーブルを Next.js から直接 CRUD |
| Go プロキシ (`goFetch`) | `conversations/route.ts:77`、`export/render/route.ts` | 状態遷移 / ジョブ制御が絡む処理 |

preference CRUD は Go に usecase がゼロなので**直接 Supabase スタイル**を採用する (§5-4 参照)。

**典型的な route 構造** (`projects/route.ts:47` を基準とする):

```
1. getToken(request) でコンテキスト取得 (Bearer ヘッダ or vodai_at Cookie)
2. verifyBearer(token) で Supabase JWT 検証 → userId 取得
3. Zod の .safeParse() で入力検証
4. repo 関数呼び出し (data/ 層に集約)
5. AppResponse(body, init, { requestId, userId }) でログ込みレスポンス
```

- エラーは `ErrResp.parse({ code, message })` を spread して `AppResponse` に渡す (`projects/route.ts:54-57`)
- `const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID()` が全ルートに共通
- `import "server-only"` / `export const runtime = "nodejs"` が慣習

#### 認証ヘルパー

- `frontend/src/app/api/v1/(lib)/storage.ts:17` — `getToken`: Bearer ヘッダ or Cookie から token を取得
- `frontend/src/app/api/v1/(lib)/auth.ts:7` — `verifyBearer(token)`: `supabaseServer()` (anon key) で `auth.getUser(token)` を呼ぶ
- `frontend/src/app/api/v1/(lib)/authCookie.ts:5` — `AUTH_ACCESS_TOKEN_COOKIE = "vodai_at"` 定数

#### DB アクセス層の命名・配置規則

既存の repo は全て **`data/<name>Repo.ts`** (camelCase) に配置:

- `frontend/src/app/api/v1/projects/data/projectsRepo.ts:1`
- `frontend/src/app/api/v1/projects/[projectId]/workspace/data/workspaceRepo.ts:1`
- `frontend/src/app/api/v1/export/(lib)/output-repo.ts:1` (kebab-case の例外が 1 件)

ブリーフが `frontend/src/features/preferences/data/preferences-repo.ts` (kebab-case + features 配下) を指定しており、**既存パターンと 2 点乖離** (§5-1, §5-2 参照)。

#### Zod スキーマ配置

全リソースで `<resource>/schema.ts` にスキーマ + DTO 型を集約:

- `frontend/src/app/api/v1/projects/schema.ts` — Request/Response スキーマと TypeScript 型を同一ファイルに定義
- `frontend/src/app/api/v1/profile/schema.ts` — `PatchProfileRequestSchema`、`ProfileResponseSchema` 等
- `frontend/src/app/api/v1/(schema)/ErrorResponseSchema.ts` — 共通エラースキーマ

---

### 2. Supabase クライアント

`frontend/src/lib/supabase/server.ts` に 2 種類が定義されている。

| 関数 | Key | persistSession | 用途 |
|------|-----|---------------|------|
| `supabaseServer()` | anon key | false | `verifyBearer` 内で `auth.getUser(token)` に使用 (JWT 検証のみ) |
| `supabaseAdmin()` | service_role key (RLS バイパス) | false | 全 DB クエリに使用。RLS バイパス + 手動 `.eq("user_id", userId)` フィルタ |

`frontend/src/lib/supabase/client.ts` は `createBrowserClient` (SSR パッケージ) で、ブラウザ側コンポーネント用。

**重要**: 既存ルートは `supabaseAdmin()` で RLS をバイパスし、クエリに `.eq("user_id", userId)` を手動で追加して所有権を担保 (`projectsRepo.ts:56-62`)。ブリーフに「RLS が効くので直叩き」とあるが、これは `supabaseAdmin()` では RLS が効かないため実態と乖離している (§5-3 参照)。

ルートハンドラ内でサーバセッション取得は:

```ts
const token = getToken(request)          // Cookie or Bearer
const { user } = await verifyBearer(token) // supabaseServer().auth.getUser(token)
```

---

### 3. Settings ページ構造

`frontend/src/app/(authed)/settings/` に以下が存在:

```
settings/
├── layout.tsx          — SettingsSidebarLayout を wrap
├── page.tsx            — /settings/profile へリダイレクト
├── profile/
│   ├── layout.tsx      — metadata 定義のみ
│   ├── page.tsx        — <ProfileForm /> を呼ぶだけ (Server Component)
│   └── ProfileForm.tsx — "use client" フォーム (useState + fetch)
├── appearance/
│   ├── layout.tsx
│   ├── page.tsx        — <ThemeSelector /> を呼ぶ (Server Component)
│   └── ThemeSelector.tsx — "use client"
├── billing/
│   └── page.tsx        — <BillingContent /> を呼ぶ (Server Component)
└── storage/
    └── page.tsx        — Server Component のみ (stub 状態)
```

- `frontend/src/components/SettingsSidebarLayout.tsx:19` — `SidebarProvider` + `Sidebar` + `SidebarInset` で構成
- `frontend/src/components/SettingsSidebar.tsx:11` — `settingsNavItems` 配列に追加すれば新ページがサイドバーに現れる

新ページの実装パターン (billing の例):
- `page.tsx`: Server Component として `<div>` でラップ + `<BillingContent />` を呼ぶ
- `BillingContent.tsx`: `"use client"` で Redux store から状態取得 + UI 組み立て

`frontend/src/features/profile/` は:
- `AvatarCropDialog.tsx` — `"use client"` コンポーネント
- `getCroppedImage.ts` — 純関数ユーティリティ

feature ディレクトリはコンポーネント + 純関数を並置するが、DB クエリは置かない。

---

### 4. shadcn/ui コンポーネント在庫

`frontend/src/components/ui/` の現状:

| コンポーネント | 在否 | パス |
|-------------|------|------|
| `Accordion` | **なし** | 未インストール |
| `Slider` | あり | `frontend/src/components/ui/slider.tsx` |
| `Badge` | あり | `frontend/src/components/ui/badge.tsx` |
| `Button` | あり | `frontend/src/components/ui/button.tsx` |
| `Dialog` | あり | `frontend/src/components/ui/dialog.tsx` |
| `Sonner` (toast) | あり | `frontend/src/components/ui/sonner.tsx` |
| `Checkbox` | あり | `frontend/src/components/ui/checkbox.tsx` |
| `Card` | あり | `frontend/src/components/ui/card.tsx` |
| `Separator` | あり | `frontend/src/components/ui/separator.tsx` |
| `Skeleton` | あり | `frontend/src/components/ui/skeleton.tsx` |

**追加が必要なもの**:
```bash
pnpm --dir frontend dlx shadcn@latest add accordion
```

`Accordion` を使わず `Tabs` (あり) や展開可能な `Card` で代替する選択肢もあるが、設計書 §7.1「アコーディオン or タブ」とブリーフ「アコーディオン」に従う場合は追加が必要。

---

### 5. テストパターン

**Vitest 設定**: `frontend/vitest.config.ts:1`
- `environment: "jsdom"`
- エイリアス: `"@v1"` → `src/app/api/v1`、`"@"` → `src`
- `"server-only"` → `src/__mocks__/server-only.ts` (空 export でスタブ)

**テストの標準 mock 規約** (`projects/route.test.ts` を参照):

```ts
vi.mock("server-only", () => ({}))

const mocks = vi.hoisted(() => ({
  appResponse: vi.fn(...),
  verifyBearer: vi.fn(),
  // repo 関数を個別に mock
  listProjects: vi.fn(),
  createProject: vi.fn(),
}))

vi.mock("@v1/(lib)/apiLogger", () => ({ apiLogger: () => ({ AppResponse: mocks.appResponse }) }))
vi.mock("@v1/(lib)/auth", () => ({ verifyBearer: mocks.verifyBearer }))
vi.mock("@v1/projects/data/projectsRepo", () => ({
  listProjects: mocks.listProjects,
  ...
}))
```

- Supabase クライアントを直接 mock するのではなく、**repo 関数を mock する**のが流儀
- `frontend/src/__test-utils__/api-helpers.ts:16` — `makeReq(options)` / `makeParams(key, value)` が共有ヘルパー
- MSW の利用は確認されず。route test は全て `vi.mock` + 手作り request オブジェクト

**スキーマ純関数のテスト例** (`profile/__tests__/schema.test.ts`):
- Zod スキーマを単体で import してバリデーション挙動をテスト
- `decay.ts` の純関数テストも同様のパターンで書ける

---

### 6. `chat_messages.metadata` の現状利用

`backend/internal/domain/chat/model.go:82`:
```go
Metadata json.RawMessage `json:"metadata"`
```

現時点で backend が書き込む metadata の構造:
- `{ "error_code": "...", "error": "..." }` — 失敗時 (`executor.go:234`)
- `{ "response_type": "...", "codegen_job_id": "..." }` — 完了時 (推測: executor から)

**`accepted` / `code_artifact_id` の参照箇所**: 設計書 §8.1 が想定しているが、backend 全体 (`backend/internal/**/*.go`) を grep した結果、**該当フィールドを読み書きするコードはゼロ**。これらのフィールドは F-K-02 で書く必要がある (本 PR スコープ外)。

frontend 側でも `chat_messages.metadata.accepted` を参照するコードは存在しない。

---

### 7. frontend types の集約箇所

`frontend/src/features/<domain>/` 単位の型集約パターン:

- `frontend/src/features/editor/types.ts` — `MediaItem`、`TimelineClip`、`Track`、`AppState` 等のコアドメイン型
- `frontend/src/features/editor/schemas.ts` — Zod スキーマ (editor types の検証用)
- `frontend/src/app/api/v1/<resource>/schema.ts` — API の Request/Response 型 (API 層)

preference 用の型集約方針:
- API 層の DTO: `frontend/src/app/api/v1/preferences/schema.ts` (他リソースと同じ場所)
- UI 層の型: `frontend/src/features/preferences/types.ts` を新設 (ブリーフ想定通り)
- DB row 型: repo ファイル内でローカル定義 (`projectsRepo.ts:5` の `ProjectRow` パターン)

Redux store (`frontend/src/store/index.ts:6`) には現在 `auth` / `projects` スライスのみ。preferences 用にスライスを追加するか、route から fetch + React local state にするかは設計判断 (§5-6 参照)。

---

### 8. lint / build / test コマンド

`justfile` より:

```bash
just frontend-lint       # pnpm --dir frontend lint  (ESLint --fix)
just frontend-test       # pnpm --dir frontend test   (Vitest)
just frontend-test-e2e   # pnpm --dir frontend test:e2e (Playwright)
```

実体:
- `pnpm --dir frontend lint` = `eslint . --fix` (config: `frontend/eslint.config.mjs`)
- `pnpm --dir frontend test` = `vitest run`
- ビルド確認: `pnpm --dir frontend build` (justfile にレシピなし → 直接 pnpm 呼び出し)

AC-5 の「`pnpm --dir frontend build` が緑」はサイドバー追加時に Server/Client Component 境界を検証するために必要。

---

## §3 新規追加が必要なもの

### ディレクトリ / ファイル

```
frontend/src/app/api/v1/preferences/
├── route.ts                          # GET 一覧
├── schema.ts                         # Zod スキーマ + DTO 型
└── [id]/
    └── route.ts                      # PATCH / DELETE

frontend/src/app/(authed)/settings/preferences/
├── layout.tsx                        # metadata 定義
└── page.tsx                          # Server Component (一覧取得 + PreferencesContainer)

frontend/src/features/preferences/
├── types.ts                          # UI 向け型 (PreferenceItem, PreferenceCategory 等)
├── components/
│   ├── PreferencesContainer.tsx      # "use client" — API fetch + state 管理
│   ├── PreferencesList.tsx           # Presentational — category 別 Accordion 一覧
│   └── PreferenceRow.tsx             # Presentational — 1 行 (title / badge / slider / delete button)
└── lib/
    └── decay.ts                      # 純関数: effective_weight = weight × exp(-λ × days)
```

**repo の配置は §5-1 で planner 確定待ち**。以下 2 案:

- 案 A: `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` (既存パターン一致、camelCase)
- 案 B: `frontend/src/features/preferences/data/preferences-repo.ts` (ブリーフ指定、kebab-case)

### shadcn/ui コンポーネント追加

```bash
# Accordion が不在。インストールが必要
pnpm --dir frontend dlx shadcn@latest add accordion
```

### Settings サイドバーへの追加

`frontend/src/components/SettingsSidebar.tsx:11` の `settingsNavItems` に 1 行追加:

```ts
{ label: "嗜好", href: "/settings/preferences", icon: BrainCircuit }
```

---

## §4 確認が取れなかった事項 (推測扱い)

1. **`supabaseAdmin()` で preference_profiles を取得した場合に RLS が発動するか** (推測): `supabaseAdmin()` は service_role key なので RLS をバイパスする。`projectsRepo.ts` と同様、`.eq("user_id", userId)` を手動で追加する必要がある。公式ドキュメント確認推奨。

2. **`sonner` の import 方法** (推測): `frontend/src/components/ui/sonner.tsx` が存在するが内部実装は未読。既存利用箇所がないため、`toast()` の呼び出し方は `sonner` パッケージのドキュメント参照が必要。

3. **ESLint 設定の details** (`frontend/eslint.config.mjs` 未読): import order や unused vars の厳格度が不明。route ファイル生成前に一度確認が必要 (推測: 既存 route に倣えば問題なし)。

4. **`decay.ts` の置き場が `features/preferences/lib/` の場合、API route から import できるか** (推測): Next.js の `server-only` 制約があるが、`features/` からの import は route から可能なはず。ただし `"use client"` なコンポーネントと共有する場合、`server-only` import が含まれていないか注意。

5. **`preference_profiles` の `source` ENUM の DB 定義** (未確認): `preference_source` 型の migration ファイルが 00009 に先行する別 migration に存在するはず (推測)。`chat`, `accept_reject`, `manual`, `system` が有効値であることは設計書で確認済み。

6. **Redux store への preferences スライス追加の要否** (推測不要): Settings ページは Route fetch + local state で完結できる。ただし weight 変更の楽観的更新を全ページ横断で共有する場合は store が有利。

---

## §5 Phase 2 planner への申し送り (意思決定が必要なポイント)

### P-01: repo ファイルの配置 [必須決定]

- **現象**: ブリーフは `frontend/src/features/preferences/data/preferences-repo.ts` を指定しているが、既存の全 repo は `frontend/src/app/api/v1/<resource>/data/<name>Repo.ts` に配置されている
- **選択肢**:
  - A: `frontend/src/app/api/v1/preferences/data/preferencesRepo.ts` → 既存パターン一致、route からの import パスが短い
  - B: `frontend/src/features/preferences/data/preferences-repo.ts` → ブリーフ準拠、UI feature と同じ namespace になる (責務混在リスク)
- **推奨**: 案 A。`.claude/rules/nextjs_backend.md` の「data/ に集約」は route 近傍の data/ を指す文脈。

### P-02: repo ファイル命名規則 [必須決定]

- **現象**: 既存は `projectsRepo.ts` (camelCase)、ブリーフは `preferences-repo.ts` (kebab-case)
- **選択肢**: camelCase (`preferencesRepo.ts`) か kebab-case (`preferences-repo.ts`) か
- **推奨**: 既存 camelCase 統一。

### P-03: Supabase クライアント選択 [必須決定]

- **現象**: ブリーフに「RLS が効くので Supabase クライアント直叩き」とあるが、既存パターンは `supabaseAdmin()` (RLS バイパス) + 手動 `.eq("user_id", userId)` フィルタ。`supabaseServer()` (anon key) では Row Level Security が anon ロールで評価されるため、認証ユーザーの RLS が適用されない
- **選択肢**:
  - A: `supabaseAdmin()` + 手動 `.eq("user_id", userId)` → 既存パターン一致
  - B: `supabaseServer()` + token セットによる RLS 適用 → ブリーフ趣旨だが現 SDK 構成では非標準
- **推奨**: 案 A。既存 profile/projects ルートと同じ防御策をとる。

### P-04: `effective_weight` 計算位置 [必須決定]

- **選択肢**:
  - A: サーバで計算して DTO に含める (`GET /api/v1/preferences` レスポンスに `effective_weight` フィールド)
  - B: クライアントで計算する (DTO は raw `weight` + `updated_at` のみ、クライアントが decay 計算)
- **影響**: A の場合 `decay.ts` は route から import → `features/lib/` では逆流になる可能性
- **推奨**: AC-1 が「effective_weight 計算済みで含まれる」と指定しているため A が自然。`decay.ts` の置き場は `frontend/src/app/api/v1/preferences/lib/decay.ts` か `frontend/src/lib/decay.ts` が良い (route から import しやすい)。

### P-05: `decay.ts` の置き場 [必須決定]

P-04 と連動。P-04 で A (サーバ計算) を選ぶ場合:
- `frontend/src/app/api/v1/preferences/lib/decay.ts` → route 専用 (移植時は別パス)
- `frontend/src/lib/preferences/decay.ts` → `src/lib/` に置けば route/UI 両方から import 可能
- `frontend/src/features/preferences/lib/decay.ts` (ブリーフ案) → UI 側からも import できるが route から `features/` へのアクセスは規約上グレーゾーン

### P-06: 未ログイン時のリダイレクト先 [設計乖離の解消]

- **現象**: AC-2 は「未ログイン時は `/login` リダイレクト」と書くが、既存 `authed/layout.tsx:14` は `unauthorized()` (= `/unauthorized` ページへ遷移)
- `/settings/preferences` は `(authed)` 配下に入るため、自動的に `authed/layout.tsx` の `unauthorized()` が適用される
- **選択肢**:
  - A: AC-2 の「/login」を「既存 `/unauthorized`」に読み替えて実装 (= 追加コード不要)
  - B: AC-2 通りに `/login` リダイレクトとし、layout.tsx を修正 (= 既存 Settings ページ全体への影響)
- **推奨**: 案 A。layout の変更はスコープ外。AC-2 の表記ミスとして 5_final.md に記録。

### P-07: preferences 用 Redux スライスの追加要否 [性能/設計判断]

- Settings ページはユーザーが直接操作するため、全アプリへの状態共有は不要
- Server Component でデータ取得 → `PreferencesContainer` の local state で管理するアプローチが軽量
- Redux スライス追加は「ページをまたいで嗜好を共有したい」ニーズが出た場合に後追い対応で良い
- **推奨**: 今回はスライスなし。local state + route fetch。

### P-08: `SettingsSidebar` の icon 選定 [細部確認]

- `lucide-react` のどのアイコンを使うか (`Brain`、`BrainCircuit`、`Sparkles` 等)
- 既存: `User`、`Palette`、`CreditCard`、`HardDrive`、`Home`
- **推奨**: `Sparkles` か `BrainCircuit`。`Brain` は直感的。planner が適切なアイコンを選定。

### P-09: API が Go プロキシを必要としない確認 [確定確認]

- `backend/internal/` 全体を grep した結果、preference を扱う usecase / repository は**ゼロ**
- preference CRUD は Next.js → Supabase 直結で完結 (`goFetch` 不要)
- Go 側の weight 更新 / バッチ抽出は本 PR スコープ外
- **結論**: Go への proxy は不要。直接 Supabase Admin でよい。planner にも確認として伝える。
