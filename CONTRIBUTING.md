# Contributing Guide
## 開発フロー

1. `master` から作業ブランチを切る。ブランチ名は `feat/<topic>` / `fix/<topic>` を基本とする (例: `feat/project-list-indexeddb-thumbnail`)。
2. TDD で開発する (探索 → Red → Green → Refactoring)。
3. commit 前にローカルで品質チェック (後述) を通す。
4. `master` に向けて PR を作成する。CI (lint / type check / test) が全て通ることを確認してマージする。

## レイヤー間の責務境界 (最重要)

変更を入れる前に「この処理はどの層の責務か」を必ず判定する。

| 層 | やること | やらないこと |
| --- | --- | --- |
| `frontend/` (Next.js) | 描画・入力・UI 状態。API Routes は CRUD / 認証 / 署名 URL 発行 | 状態遷移ロジック、ジョブ制御、複数テーブルをまたぐ整合性担保 |
| `backend/` (Go) | ジョブ制御・状態遷移 (`queued → running → done`)、リトライ / 優先度 / DLQ、LLM 集約 | UI 都合のデータ整形 |
| `worker/` (Python) | ASR・話者分離・感情検出・シーン検出・意図抽出・嗜好更新 | Remotion コード生成 |

通信は `frontend → backend` が REST、`backend → worker` が Redis BRPOP。frontend から worker へ直接通信する経路を作らない。

各層の詳細なコーディング規約は `.claude/rules/` 配下 (`frontend.md` / `nextjs_backend.md` / `backend.md`) を参照。

## コミット規約

- コミットメッセージは **gitmoji + スコープ + 日本語要約** の形式に寄せる。
  - 例: `🐛 projects: ゴミ箱移動時に IndexedDB のサムネイルキャッシュも削除する`
  - 例: `feat(editor): ✨ お気に入り表示をメディアパネルに統合`
- よく使う絵文字: `✨` 機能追加 / `🐛` バグ修正 / `💄` UI・スタイル / `♻️` リファクタリング / `📝` ドキュメント
- 1 コミット 1 関心事を守る。

## commit 前チェック (CI と同一)

CI (`.github/workflows/ci-{frontend,backend,worker}.yml`) は push / PR 時に以下を実行する。commit 前にローカルで同じものを通すこと。

| 層 | Lint / Type Check | Test |
| --- | --- | --- |
| frontend | `just frontend-lint` (ESLint --fix) + `pnpm exec tsc --noEmit` | `just frontend-test` (Vitest。CI は coverage 付き) |
| backend | `just backend-lint` (golangci-lint --fix) | `just backend-test` (go test ./...) |
| worker | `just worker-lint` (ruff --fix) + `uv run ty check` | `just worker-test` (pytest。CI は unit のみ) |

注意点:

- CI の lint ジョブは `--fix` の自動修正を bot が commit & push する。**fork からの PR では push できず必ず失敗する**ので、ローカルで fix 済みの状態にしてから push すること。
- worker の統合テスト (`-m integration`) は Redis / MinIO の起動が必要で CI では走らない。ローカルで `just docker-up` してから `just worker-test -m integration` で実行する。
- Playwright E2E (`just frontend-test-e2e`) も CI 対象外。UI の大きな変更時はローカルで回す。

## API 契約 (OpenAPI) の変更手順

**正本は Zod スキーマ** (`frontend/src/app/api/v1/**/schema.ts`)。`openapi/**/openapi.yaml` は生成物なので直接編集しない。

```bash
cd frontend
pnpm generate:openapi   # Zod スキーマ → openapi.yaml 生成 + split
pnpm generate:types     # openapi.yaml → TypeScript 型定義 (src/types/api.d.ts)
```

PR チェックリスト:

- [ ] API スキーマ変更時、`pnpm generate:openapi` で YAML を再生成した
- [ ] `pnpm generate:types` で型定義を再生成した
- [ ] 破壊的変更がないことを確認した (あれば `v2` を検討)

## ドキュメント同期規約

仕様や実装を変更したら、**同じタスク内で** `docs/` 配下の対応ドキュメントを更新する。

- `docs/design/product-design.md` — プロダクト設計
- `docs/design/chat-design.md` — チャット / AI パイプライン設計
- `docs/design/preference-design.md` — 嗜好メモリ設計
- `docs/implementation/implementation-order.md` — 全体実装順序

docs 配下の構成は [docs/README.md](docs/README.md) を参照。

## 環境変数

- `backend/.env` / `frontend/.env` / `worker/.env` は各 `.env.example` をコピーして作成し、**リポジトリには commit しない**。
- 新しい環境変数を追加したら、対応する `.env.example` と (production 用なら) `docker/infra/.env.production.example` も同時に更新する。
- secret の管理方針は [docs/operations/secrets.md](docs/operations/secrets.md) を参照。
