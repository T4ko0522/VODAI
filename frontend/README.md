# Frontend (Next.js)

描画・入力・UI 状態を担う層。API Routes (`src/app/api/v1/**`) は **CRUD / 認証 / 署名 URL 発行**に限定し、状態遷移やジョブ制御は持たない (それらは Go backend の責務)。

## 必要要件

- Node.js / pnpm (バージョンはルートの `mise.toml` でピン留め。`mise install` で導入)

## コマンド

ルートの `just` レシピ経由が基本 (`fe-*` は略称エイリアス)。

```bash
just setup-frontend      # pnpm install
just frontend-dev        # next dev --turbopack
just frontend-lint       # eslint --fix
just frontend-test       # Vitest (unit / component)
just frontend-test-e2e   # Playwright (E2E)
```

`frontend/` 内で直接実行する場合は `pnpm dev` / `pnpm lint` / `pnpm test` / `pnpm test:e2e` など (`package.json` の scripts を参照)。型チェックは `pnpm exec tsc --noEmit` (CI でも実行される)。

環境変数は `.env.example` をコピーして `.env` を作成する。

## ディレクトリ構成

```
frontend/src/
├── app/          # App Router。画面 (Page) と API Routes (app/api/v1/**)
├── components/   # UI コンポーネント (components/ui/ は shadcn/ui ベンダー扱い)
├── features/     # 機能単位の Container コンポーネント (API/状態を持つ)
├── hooks/        # 共有カスタムフック
├── lib/          # ユーティリティ・クライアント
├── store/        # Redux Toolkit ストア
├── types/        # 型定義 (api.d.ts は OpenAPI からの生成物)
├── __mocks__/ __test-utils__/  # テスト補助
└── proxy.ts
```

## API 契約と型生成

API Routes の**正本は Zod スキーマ** (`src/app/api/v1/**/schema.ts`)。スキーマを変更したら型生成を再実行する。

```bash
pnpm generate:openapi   # Zod スキーマ → ../openapi/**/openapi.yaml
pnpm generate:types     # openapi.yaml → src/types/api.d.ts
```

## コーディング規約

- コンポーネント設計 (Page / Container / Presentational)・Server/Client Component の使い分け・状態管理・Tailwind の書き方は [.claude/rules/frontend.md](../.claude/rules/frontend.md) を参照
- API Routes の書き方 (validate → auth → repo → response) は [.claude/rules/nextjs_backend.md](../.claude/rules/nextjs_backend.md) を参照
- `components/ui/` (shadcn/ui) は直接改造せず、挙動変更は Wrapper コンポーネントで行う
