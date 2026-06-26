#!/usr/bin/env bash
# backend-dev: API + Worker + RenderWorker を同時起動するスクリプト (Linux / macOS)
# justfile の backend-dev レシピから呼び出される。dev.ps1 と同じ挙動になるよう揃えてある。
set -euo pipefail

# スクリプト自身のディレクトリを基準に backend/ に移動
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "${SCRIPT_DIR}/.."

if [ ! -f .env ]; then
    printf '[ERROR] backend/.env が見つかりません。.env.example からコピーして作成してください\n' >&2
    exit 1
fi

# .env をパース (シェル評価を通さないので $var や $(...) は展開されない)
while IFS= read -r raw || [ -n "${raw}" ]; do
    line="${raw%$'\r'}"
    # 前後の空白除去
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line%"${line##*[![:space:]]}"}"
    [ -z "${line}" ] && continue
    case "${line}" in \#*) continue ;; esac
    case "${line}" in
        export\ *) line="${line#export }" ;;
    esac
    key="${line%%=*}"
    # key= の形式でなければスキップ
    [ "${key}" = "${line}" ] && continue
    # 末尾空白除去
    key="${key%"${key##*[![:space:]]}"}"
    # キーが識別子として妥当か検査
    case "${key}" in
        [A-Za-z_]*) ;;
        *) continue ;;
    esac
    case "${key}" in
        *[!A-Za-z0-9_]*) continue ;;
    esac
    value="${line#*=}"
    # 先頭空白除去
    value="${value#"${value%%[![:space:]]*}"}"

    was_quoted=0
    if [ "${#value}" -ge 2 ]; then
        first="${value:0:1}"
        last="${value: -1}"
        if { [ "${first}" = '"' ] && [ "${last}" = '"' ]; } || { [ "${first}" = "'" ] && [ "${last}" = "'" ]; }; then
            value="${value:1:${#value}-2}"
            was_quoted=1
        fi
    fi
    if [ "${was_quoted}" -eq 0 ]; then
        # 非クォート値のみ、空白+# 以降のインラインコメントを除去
        # Bash の正規表現で先頭から「空白 + #」を探す
        if [[ "${value}" =~ [[:space:]]+# ]]; then
            value="${value%%[[:space:]]#*}"
            value="${value%"${value##*[![:space:]]}"}"
        fi
    fi
    export "${key}=${value}"
done < .env

printf '[INFO] ENV=%s API_PORT=%s LOG_LEVEL=%s\n' "${ENV:-?}" "${API_PORT:-?}" "${LOG_LEVEL:-?}"

if ! command -v go >/dev/null 2>&1; then
    printf '[ERROR] go コマンドが見つかりません。mise をアクティベートしてください。\n' >&2
    printf '        例: `mise activate bash` をシェル初期化スクリプトに追加、または PATH に shims を通す\n' >&2
    exit 1
fi

ESC=$'\033'
RESET="${ESC}[0m"
PREFIX_API="${ESC}[36m[api]         ${RESET} "
PREFIX_WORKER="${ESC}[35m[worker]      ${RESET} "
PREFIX_RENDER="${ESC}[33m[renderworker]${RESET} "

# 各プロセスを独立したプロセスグループで起動するためジョブ制御を有効化
set -m

pids=()
exit_code=0

cleanup() {
    trap - INT TERM EXIT
    for pid in "${pids[@]}"; do
        if kill -0 "${pid}" 2>/dev/null; then
            # プロセスグループごと止める (go run が spawn した子も含めて落とすため)
            kill -TERM "-${pid}" 2>/dev/null || kill -TERM "${pid}" 2>/dev/null || true
        fi
    done
    # 残った子も合わせて回収
    wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

start_go() {
    local prefix=$1
    shift
    # サブシェル内で go を exec し、stdout/stderr をプレフィックス付きで親へ流す
    (
        exec go "$@" 2>&1
    ) | awk -v p="${prefix}" '{ print p $0; fflush(); }' &
    pids+=("$!")
}

start_go "${PREFIX_API}"    run ./cmd/api
start_go "${PREFIX_WORKER}" run ./cmd/worker
start_go "${PREFIX_RENDER}" run ./cmd/renderworker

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
