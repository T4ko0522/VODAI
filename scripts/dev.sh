#!/usr/bin/env bash
# dev: frontend + backend (api/worker/renderworker) + python worker を同時起動する。
# justfile の `dev` レシピから呼び出される (Linux / macOS)。
# - env の読み込みは各層に委ねる (frontend: Next.js が frontend/.env,
#   backend: backend/scripts/dev.sh が backend/.env, worker: uv --env-file が worker/.env)
# - Ctrl+C でプロセスグループごと全体を止める
# - どれかひとつが落ちたら残りも止めて exit する
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "${SCRIPT_DIR}/.."

for cmd in pnpm go uv; do
    if ! command -v "${cmd}" >/dev/null 2>&1; then
        printf '[ERROR] %s コマンドが見つかりません。`nix develop -c just dev` で起動してください。\n' "${cmd}" >&2
        exit 1
    fi
done

ESC=$'\033'
RESET="${ESC}[0m"
PREFIX_FRONT="${ESC}[32m[frontend]    ${RESET} "
PREFIX_WORK="${ESC}[35m[python-worker]${RESET} "

# 各プロセスを独立したプロセスグループで起動するためジョブ制御を有効化
set -m

pids=()
exit_code=0

cleanup() {
    trap - INT TERM EXIT
    for pid in "${pids[@]}"; do
        if kill -0 "${pid}" 2>/dev/null; then
            # プロセスグループごと止める (pnpm/uv が spawn した子も含めて落とすため)
            kill -TERM "-${pid}" 2>/dev/null || kill -TERM "${pid}" 2>/dev/null || true
        fi
    done
    wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

start_prefixed() {
    local prefix=$1
    shift
    (
        exec "$@" 2>&1
    ) | awk -v p="${prefix}" '{ print p $0; fflush(); }' &
    pids+=("$!")
}

start_bare() {
    # backend/scripts/dev.sh は自前で [api] / [worker] / [renderworker] のプレフィックスを
    # 付けて出力するため、こちらでは重ねずそのまま流す。
    (
        exec "$@"
    ) &
    pids+=("$!")
}

start_prefixed "${PREFIX_FRONT}" bash -c 'cd frontend && exec pnpm dev'
start_bare                       bash -c 'exec backend/scripts/dev.sh'
start_prefixed "${PREFIX_WORK}"  bash -c 'cd worker && exec uv run --env-file .env vodai-job-loop'

# いずれかのプロセスが終わったら、全体を止めて終了する
while true; do
    for pid in "${pids[@]}"; do
        if ! kill -0 "${pid}" 2>/dev/null; then
            wait "${pid}" 2>/dev/null || exit_code=$?
            exit "${exit_code}"
        fi
    done
    sleep 0.3
done
