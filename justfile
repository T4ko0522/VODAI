# VODAI — プロジェクト横断タスクランナー
# 使い方: `just` でレシピ一覧、`just <recipe>` で実行
# 前提: Windows ネイティブ PowerShell 7 (pwsh) 環境。WSL / Git Bash からは実行しない

set shell := ["pwsh.exe", "-NoProfile", "-NoLogo", "-ExecutionPolicy", "Bypass", "-Command"]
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
# レシピのコマンドを stdout に再表示するため、Write-Host や `just --list` のように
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

# ==========================================================================
# セットアップ
# ==========================================================================

# 全レイヤーの依存関係をインストール
setup: setup-frontend setup-backend setup-worker
    @Write-Host "[OK] 全レイヤーのセットアップ完了"

setup-frontend:
    Set-Location {{frontend_dir}}; pnpm install

setup-backend:
    Set-Location {{backend_dir}}; go mod download

setup-worker:
    Set-Location {{worker_dir}}; uv sync --all-groups

# ==========================================================================
# Frontend (Next.js)
# ==========================================================================

frontend-dev:
    Set-Location {{frontend_dir}}; pnpm dev

frontend-lint:
    Set-Location {{frontend_dir}}; pnpm lint

# Vitest による単体・コンポーネントテスト
frontend-test *args:
    Set-Location {{frontend_dir}}; pnpm test {{args}}

# Playwright による E2E テスト
frontend-test-e2e *args:
    Set-Location {{frontend_dir}}; pnpm test:e2e {{args}}

# ==========================================================================
# Backend (Go)
# ==========================================================================

# API + Worker を同時起動 (Ctrl+C で両方停止)
backend-dev:
    & "{{backend_dir}}/scripts/dev.ps1"

backend-lint:
    Set-Location {{backend_dir}}; golangci-lint run

backend-test *args:
    Set-Location {{backend_dir}}; go test ./... {{args}}

# ==========================================================================
# Worker (Python)
# ==========================================================================

# Redis BRPOP で Go からのジョブを受け取るワーカーループ
worker-dev:
    Set-Location {{worker_dir}}; uv run --env-file .env vodai-job-loop

worker-lint:
    Set-Location {{worker_dir}}; uv run ruff check src/ tests/

worker-test *args:
    Set-Location {{worker_dir}}; uv run pytest -q {{args}}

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
