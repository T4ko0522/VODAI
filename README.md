# 名称 (仮) VODAI - ぼっだい

## プロダクト概要

Remotionを軸に、**Reactコード**で動画編集を行うWebアプリケーション。簡単な編集は**Reactコードのプリセット**を用意し、それを適度に適用する形で行う。
ユーザーはLLMと対話しながら「どのような編集をしたいか」を指示し、LLMがその意図をもとに **AIコーディングエージェント** にRemotion用Reactコード生成（またはプリセット適用）を指示する。
また、対話履歴や編集の採用/却下から **ユーザーの好み（編集嗜好）をメモリとして蓄積**し、継続利用で提案品質を改善する。

## 技術選定

| 領域 | 技術 |
| ------ | ------ |
| Video Framework | Remotion |
| Frontend | Next.js, TypeScript, TailwindCSS, shadcn/ui |
| Backend (CRUD/API) | Next.js |
| Backend (ジョブ/レンダ) | Go |
| AI Worker | Python（対話制御、Whisper 文字起こし） |
| AI Coding Agent | Claude API |
| GPU / レンダ | Vast.ai |
| DB | Supabase Postgres |
| Storage | MinIO |
| Queue | Redis |

## 実行コマンド

開発用タスクは [`just`](https://github.com/casey/just) に集約しています。レシピ一覧は `just` または `just --list` で確認してください。

### 初回セットアップ

```bash
just setup   # frontend / backend / worker の依存をインストール
```

`backend/.env` と `frontend/.env` は、それぞれの `.env.example` をコピーして用意してください。

### 開発

```bash
just docker-up      # Redis + MinIO を起動
just backend-dev    # Go API + Worker を同時起動
just worker-dev     # Python Worker (ジョブループ)
just frontend-dev   # Next.js (Turbopack)
```

### 品質チェック

```bash
just frontend-lint
just backend-lint
just backend-test
just worker-lint
just worker-test
```

## Production Docker Deploy

Frontend は Vercel にデプロイする前提のため、Docker production 構成には含めていません。
Docker で起動する対象は Redis / MinIO / Go API / Go Worker / Python Worker / Render Worker / Render Sandbox image です。

### 初回

```bash
cp docker/infra/.env.production.example docker/infra/.env.production
# docker/infra/.env.production の secret と Vercel の URL を設定する
just docker-prod-up
```

`justfile` は PowerShell 前提です。Linux サーバーで直接実行する場合は次のコマンドを使います。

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

Go API はデフォルトで `127.0.0.1:8081` に bind されます。TLS 終端や公開は nginx / Caddy / Cloudflare Tunnel などのリバースプロキシで行い、Vercel 側の `GO_BACKEND_URL` に公開 URL を設定してください。Vercel 側の `GO_SERVICE_TOKEN` は `docker/infra/.env.production` の `GO_SERVICE_TOKEN` と同じ値にします。

MinIO もデフォルトでは `127.0.0.1:9000` / `127.0.0.1:9001` に bind します。外部公開が必要な場合だけ `MINIO_API_BIND` / `MINIO_CONSOLE_BIND` を変更してください。

### 運用コマンド

```bash
just docker-prod-build
just docker-prod-up
just docker-prod-logs
just docker-prod-down
```

`renderworker` は Docker socket を使って `SANDBOX_IMAGE` の使い捨てコンテナを起動します。`RENDERWORKER_TMP_DIR` はホストと `renderworker` コンテナで共有される bind mount なので、Docker を rootless やリモート daemon で動かす場合は、その daemon から見えるホストパスを指定してください。

Python worker は production image に `worker/models/` を同梱しません。デフォルトの `EMOTION_MODEL` は HuggingFace Hub の base model にしているため、ローカル fine-tuned model を使う場合は model 配布方法を決めたうえで `EMOTION_MODEL` と volume mount を追加してください。
