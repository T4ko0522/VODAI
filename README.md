# 名称 (仮) VODAI - ぼっだい

## アーキテクチャと各階層の役割

```
ブラウザ ──REST──> frontend (Next.js)
                     │  API Routes: CRUD / 認証 / 署名URL のみ
                     ▼ REST (service token)
                  backend (Go)
                     │  ジョブ制御・状態遷移 (queued→running→done)
                     │  リトライ / 優先度 / DLQ / LLM 集約
                     ▼ Redis BRPOP
                  worker (Python)
                        ASR / 話者分離 / 感情検出 / シーン検出 / 嗜好更新
```

| ディレクトリ | 役割 | 詳細 |
| --- | --- | --- |
| `frontend/` | Next.js。描画・入力・UI 状態。API Routes は CRUD / 認証 / 署名 URL 発行に限定 | [frontend/README.md](frontend/README.md) |
| `backend/` | Go。ジョブ制御と状態遷移、リトライ / 優先度 / DLQ、LLM 集約 (`cmd/api` / `cmd/worker` / `cmd/renderworker`) | [backend/README.md](backend/README.md) |
| `worker/` | Python。ASR (Voxtral / Chirp 3) + 話者分離 (pyannote) + 感情検出 (wav2vec2) + シーン検出。Remotion コードは生成しない | [worker/README.md](worker/README.md) |
| `openapi/` | API 契約 (public / internal-control)。正本は frontend の Zod スキーマ | [openapi/README.md](openapi/README.md) |
| `docker/` | 開発用 infra (Redis + MinIO) と production compose | — |
| `docs/` | 設計書・運用資料・作業ログ | [docs/README.md](docs/README.md) |
| `supabase/` | Supabase (Postgres) マイグレーション | — |
| `scripts/` | 開発補助スクリプト | — |

通信経路の原則: `frontend → backend` は REST、`backend → worker` は Redis BRPOP。結果はキューまたは DB 経由で戻る。**frontend が worker と直接通信することはない。**

## 技術選定

| 領域 | 技術 |
| ------ | ------ |
| Video Framework | Remotion |
| Frontend | Next.js, TypeScript, TailwindCSS, shadcn/ui |
| Backend (CRUD/API) | Next.js API Routes |
| Backend (ジョブ/レンダ) | Go |
| AI Worker | Python (ASR: Voxtral / Chirp 3、話者分離: pyannote、感情: wav2vec2) |
| LLM (チャット / コード生成) | OpenAI 互換 API (Gemini / Ollama などエンドポイント切替可) |
| DB | Supabase Postgres |
| Storage | MinIO |
| Queue | Redis |

## セットアップ

### 必要ツール

ツールチェーン (Node / Go / Python / pnpm / uv / just / golangci-lint) は [mise](https://mise.jdx.dev/) で `mise.toml` にピン留めしている。加えて worker の実行には `ffmpeg` / `ffprobe` が PATH 上に必要。

```bash
mise install   # ピン留めされたツールチェーンを一括インストール
```

### 初回セットアップ

```bash
just setup   # frontend / backend / worker の依存をインストール
# 個別: just setup-frontend / setup-backend / setup-worker
```

`backend/.env`・`frontend/.env`・`worker/.env` は、それぞれのディレクトリの `.env.example` をコピーして作成する。

### 開発サーバ起動

開発用タスクは [`just`](https://github.com/casey/just) に集約している (Windows は PowerShell 7、Linux / macOS は POSIX `sh` で動くクロスプラットフォーム構成)。レシピ一覧は `just` または `just --list` で確認できる。

```bash
just dev            # infra + frontend + backend + worker を一括起動 (Ctrl+C で停止)
```

または個別に:

```bash
just docker-up      # Redis + MinIO を起動
just backend-dev    # Go API + Worker を同時起動
just worker-dev     # Python Worker (Redis BRPOP ジョブループ)
just frontend-dev   # Next.js (Turbopack)
```

### 品質チェック

```bash
just frontend-lint       # ESLint (--fix)
just frontend-test       # Vitest (unit / component)
just frontend-test-e2e   # Playwright (E2E)
just backend-lint        # golangci-lint run
just backend-test        # go test ./...
just worker-lint         # ruff check src/ tests/
just worker-test         # pytest -q
```

`frontend-test` / `frontend-test-e2e` / `backend-test` / `worker-test` は `*args` を受け取れる (例: `just fe-test --watch`)。CI で実行されるチェックの詳細は [CONTRIBUTING.md](CONTRIBUTING.md) を参照。

## ドキュメント

- [CONTRIBUTING.md](CONTRIBUTING.md) — 開発フロー・PR 運用・CI・API 契約の変更手順
- [docs/README.md](docs/README.md) — docs 配下の索引
- [docs/design/product-design.md](docs/design/product-design.md) — プロダクト設計書
- [docs/implementation/implementation-order.md](docs/implementation/implementation-order.md) — 実装順序
- [docs/operations/](docs/operations/) — デプロイ・運用資料 (Cloudflare Tunnel 構成、Closed Beta 引き継ぎなど)

## Production Docker Deploy

Frontend は Vercel にデプロイする前提のため、Docker production 構成には含めていない。
Docker で起動する対象は Redis / MinIO / Go API / Go Worker / Python Worker / Render Worker / Render Sandbox image。実際のデプロイ手順・構成の詳細は [docs/operations/](docs/operations/) を参照。

### 初回

```bash
cp docker/infra/.env.production.example docker/infra/.env.production
# docker/infra/.env.production の secret と Vercel の URL を設定する
just docker-prod-up
```

`just` が使えないサーバ上では compose を直接叩く:

```bash
docker compose --env-file docker/infra/.env.production \
  -f docker/infra/compose.yml \
  -f docker/infra/compose.prod.yml \
  --profile build-only \
  build api python-worker render-sandbox

docker compose --env-file docker/infra/.env.production \
  -f docker/infra/compose.yml \
  -f docker/infra/compose.prod.yml \
  up -d redis minio minio-init api go-worker python-worker renderworker
```

Go API はデフォルトで `127.0.0.1:8081` に bind される。TLS 終端や公開は nginx / Caddy / Cloudflare Tunnel などのリバースプロキシで行い、Vercel 側の `GO_BACKEND_URL` に公開 URL を設定する。Vercel 側の `GO_SERVICE_TOKEN` は `docker/infra/.env.production` の `GO_SERVICE_TOKEN` と同じ値にする。

MinIO もデフォルトでは `127.0.0.1:9000` / `127.0.0.1:9001` に bind する。外部公開が必要な場合だけ `MINIO_API_BIND` / `MINIO_CONSOLE_BIND` を変更する。

### 運用コマンド

```bash
just docker-prod-build
just docker-prod-up
just docker-prod-logs
just docker-prod-down
```

`renderworker` は Docker socket を使って `SANDBOX_IMAGE` の使い捨てコンテナを起動する。`RENDERWORKER_TMP_DIR` はホストと `renderworker` コンテナで共有される bind mount なので、Docker を rootless やリモート daemon で動かす場合は、その daemon から見えるホストパスを指定する。

Python worker は production image に `worker/models/` を同梱しない。デフォルトの `EMOTION_MODEL` は HuggingFace Hub の base model にしているため、ローカル fine-tuned model を使う場合は model 配布方法を決めたうえで `EMOTION_MODEL` と volume mount を追加する。
