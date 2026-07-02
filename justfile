# VODAI — プロジェクト横断タスクランナー
# 使い方: `just` でレシピ一覧、`just <recipe>` で実行
# 前提:
#   - Windows: PowerShell 7 (pwsh.exe) が PATH 上にあること
#   - Linux / macOS: POSIX 互換の `sh` が PATH 上にあること
# OS 別の挙動差は `windows-shell` と `[unix]` / `[windows]` 属性で吸収する。
# ディレクトリ移動は `[working-directory: '...']` 属性に統一し、
# レシピ本文には OS 非依存のコマンド (pnpm / uv / go / docker など) だけを書く。

set shell := ["sh", "-cu"]
set windows-shell := ["pwsh.exe", "-NoProfile", "-NoLogo", "-ExecutionPolicy", "Bypass", "-Command"]

# --- ディレクトリ ---
frontend_dir := "frontend"
backend_dir  := "backend"
worker_dir   := "worker"
infra_dir    := "docker/infra"

# --- Docker Compose (開発用) ---
compose := "docker compose --env-file " + infra_dir + "/.env.dev -f " + infra_dir + "/compose.yml -f " + infra_dir + "/compose.dev.yml"
prod_env := infra_dir + "/.env.production"
prod_compose := "docker compose --env-file " + prod_env + " -f " + infra_dir + "/compose.yml -f " + infra_dir + "/compose.prod.yml"
prod_compose_build := prod_compose + " --profile build-only"

# `@` プレフィックスはコマンド本体の表示を抑止する。just のデフォルト挙動は
# レシピのコマンドを stdout に再表示するため、`just --list` のように
# 出力自体が目的のレシピでは `@` を付け、ビルド/テスト系のレシピでは付けない
# （実行コマンドが見えた方がデバッグしやすい）。
default:
    @just --list

# --- 略称エイリアス ---
alias fe-dev      := frontend-dev
alias fe-lint     := frontend-lint
alias fe-test     := frontend-test
alias fe-test-e2e := frontend-test-e2e
alias be-dev     := backend-dev
alias be-lint    := backend-lint
alias be-test    := backend-test
alias dr-up      := docker-up
alias dr-down    := docker-down
alias dr-restart := docker-restart
alias dr-build   := docker-build
alias dr-prod-build := docker-prod-build
alias dr-prod-up    := docker-prod-up
alias dr-prod-down  := docker-prod-down
alias wk-dev     := worker-dev
alias wk-lint    := worker-lint
alias wk-test    := worker-test
alias up         := dev
alias down       := dev-down

# ==========================================================================
# 一括起動 (infra + frontend + backend + worker)
# ==========================================================================

# infra (Redis + MinIO) を立ち上げつつ、frontend / backend / python worker を
# 同時起動する。Ctrl+C で全部止まる。dev サーバをまとめて回したい時の入口。
[unix]
dev: docker-up
    scripts/dev.sh

[windows]
dev: docker-up
    & "scripts/dev.ps1"

# dev で立てた docker infra を停止する。frontend / backend / worker 側は
# `dev` が Ctrl+C 経由で自分で落とす前提。ここでは infra だけ確実に片付ける。
dev-down: docker-down

# ==========================================================================
# セットアップ
# ==========================================================================

# 全レイヤーの依存関係をインストール
setup: setup-frontend setup-backend setup-worker
    @echo "[OK] 全レイヤーのセットアップ完了"

[working-directory: 'frontend']
setup-frontend:
    pnpm install

[working-directory: 'backend']
setup-backend:
    go mod download

[working-directory: 'worker']
setup-worker:
    uv sync --all-groups

# ==========================================================================
# Frontend (Next.js)
# ==========================================================================

[working-directory: 'frontend']
frontend-dev:
    pnpm dev

[working-directory: 'frontend']
frontend-lint:
    pnpm lint

# Vitest による単体・コンポーネントテスト
[working-directory: 'frontend']
frontend-test *args:
    pnpm test {{args}}

# Playwright による E2E テスト
[working-directory: 'frontend']
frontend-test-e2e *args:
    pnpm test:e2e {{args}}

# ==========================================================================
# Backend (Go)
# ==========================================================================

# API + Worker を同時起動 (Ctrl+C で両方停止)
# OS ごとに起動スクリプトを分ける。挙動 (env ロード / 子プロセス管理) は両者で揃える。
[unix]
backend-dev:
    {{backend_dir}}/scripts/dev.sh

[windows]
backend-dev:
    & "{{backend_dir}}/scripts/dev.ps1"

[working-directory: 'backend']
backend-lint:
    golangci-lint run

[working-directory: 'backend']
backend-test *args:
    go test ./... {{args}}

# ==========================================================================
# Worker (Python)
# ==========================================================================

# Redis BRPOP で Go からのジョブを受け取るワーカーループ
[working-directory: 'worker']
worker-dev:
    uv run --env-file .env vodai-job-loop

[working-directory: 'worker']
worker-lint:
    uv run ruff check src/ tests/

[working-directory: 'worker']
worker-test *args:
    uv run pytest -q {{args}}

# ==========================================================================
# Docker Infra (Redis / MinIO)
# ==========================================================================

docker-up:
    {{compose}} up -d

docker-down:
    {{compose}} down

docker-restart: docker-down docker-up

docker-build:
    {{compose}} build

# ==========================================================================
# Docker Prod (Frontend は Vercel で別デプロイ)
# ==========================================================================

# backend / worker / render sandbox の production image をビルド
docker-prod-build:
    {{prod_compose_build}} build api python-worker render-sandbox

# Redis / MinIO / Go API / Go Worker / Python Worker / Render Worker を起動
docker-prod-up: docker-prod-build
    {{prod_compose}} up -d redis minio minio-init api go-worker python-worker renderworker

docker-prod-down:
    {{prod_compose}} down

docker-prod-logs *args:
    {{prod_compose}} logs -f {{args}}
