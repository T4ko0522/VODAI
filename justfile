# VODAI — プロジェクト横断タスクランナー
# 使い方: `just` でレシピ一覧、`just <recipe>` で実行

set shell := ["bash", "-c"]
set windows-shell := ["bash", "-c"]

# --- ディレクトリ ---
frontend_dir := "frontend"
backend_dir  := "backend"
worker_dir   := "worker"
infra_dir    := "docker/infra"

# --- Docker Compose (開発用) ---
compose := "docker compose --env-file " + infra_dir + "/.env.dev -f " + infra_dir + "/compose.yml -f " + infra_dir + "/compose.dev.yml"

# 既定: レシピ一覧
default:
    @just --list

# --- 略称エイリアス ---
alias fe-dev     := frontend-dev
alias fe-lint    := frontend-lint
alias be-dev     := backend-dev
alias be-lint    := backend-lint
alias be-test    := backend-test
alias dr-up      := docker-up
alias dr-down    := docker-down
alias dr-restart := docker-restart
alias dr-build   := docker-build
alias wk-dev     := worker-dev
alias wk-lint    := worker-lint
alias wk-test    := worker-test

# ==========================================================================
# セットアップ
# ==========================================================================

# 全レイヤーの依存関係をインストール
setup: setup-frontend setup-backend setup-worker
    @echo "[OK] 全レイヤーのセットアップ完了"

setup-frontend:
    cd {{frontend_dir}} && pnpm install

setup-backend:
    cd {{backend_dir}} && go mod download

setup-worker:
    cd {{worker_dir}} && uv sync --all-groups

# ==========================================================================
# Frontend (Next.js)
# ==========================================================================

frontend-dev:
    cd {{frontend_dir}} && pnpm dev

frontend-lint:
    cd {{frontend_dir}} && pnpm lint

# ==========================================================================
# Backend (Go)
# ==========================================================================

# API + Worker を同時起動 (Ctrl+C で両方停止)
backend-dev:
    #!/usr/bin/env bash
    set -euo pipefail
    cd {{backend_dir}}
    if [ ! -f .env ]; then
      echo "[ERROR] backend/.env が見つかりません。.env.example からコピーして作成してください" >&2
      exit 1
    fi
    # .env は shell として評価せず、KEY=VALUE を文字列としてパースして export する
    # ($var 展開や $(...) 実行を避ける。旧 start.ps1 の挙動と揃える)
    while IFS= read -r line || [ -n "$line" ]; do
      line="${line%$'\r'}"
      # 前後の空白を削除
      line="${line#"${line%%[![:space:]]*}"}"
      line="${line%"${line##*[![:space:]]}"}"
      # 空行・コメント行はスキップ
      case "$line" in
        ''|\#*) continue ;;
      esac
      # `export ` prefix を許容
      case "$line" in
        export\ *) line="${line#export }" ;;
      esac
      # `=` が無い行は無視
      case "$line" in
        *=*) ;;
        *) continue ;;
      esac
      key="${line%%=*}"
      value="${line#*=}"
      # キー側の空白は不正なので除去して検証
      key="${key%"${key##*[![:space:]]}"}"
      case "$key" in
        ''|*[!A-Za-z0-9_]*) continue ;;
      esac
      # 値を囲むクォートのみを剥がす (中身は評価しない)
      if [ "${#value}" -ge 2 ]; then
        first="${value:0:1}"
        last="${value: -1}"
        if { [ "$first" = '"' ] && [ "$last" = '"' ]; } || { [ "$first" = "'" ] && [ "$last" = "'" ]; }; then
          value="${value:1:${#value}-2}"
        fi
      fi
      export "$key=$value"
    done < .env
    echo "[INFO] ENV=${ENV:-?} API_PORT=${API_PORT:-?} LOG_LEVEL=${LOG_LEVEL:-?}"
    trap 'kill 0' INT TERM EXIT
    (go run ./cmd/api 2>&1 | sed 's/^/[api] /') &
    (go run ./cmd/worker 2>&1 | sed 's/^/[worker] /') &
    wait

backend-lint:
    cd {{backend_dir}} && golangci-lint run

backend-test *args:
    cd {{backend_dir}} && go test ./... {{args}}

# ==========================================================================
# Worker (Python)
# ==========================================================================

# Redis BRPOP で Go からのジョブを受け取るワーカーループ
worker-dev:
    cd {{worker_dir}} && uv run vodai-job-loop

worker-lint:
    cd {{worker_dir}} && uv run ruff check src/ tests/

worker-test *args:
    cd {{worker_dir}} && uv run pytest -q {{args}}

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
