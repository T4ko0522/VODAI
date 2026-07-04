# Build Sandbox イメージ
# 使い捨てコンテナとして実行される。ユーザーコードを隔離環境でレンダリングする。
#
# セキュリティ:
#   - 非 root 実行 (UID 1000)
#   - Orchestrator 側で read-only rootfs, CAP 全 drop, ネットワーク none を強制
#
# 使用方法:
#   docker build -t vodai-render-sandbox:latest .
#   (Orchestrator が dockerode 経由で起動する。手動実行は開発用途のみ)

FROM node:20-slim AS base

# Chromium 依存パッケージ (Remotion SSR が headless Chromium を使用)
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    fonts-noto-cjk \
    fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

# Remotion が Chromium のパスを見つけられるように設定
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV CHROMIUM_PATH=/usr/bin/chromium

# 再現性 (同一入力→同一出力) のための環境固定。
# Orchestrator (internal/renderworker/sandbox.go) も実行時に同値を Env で渡すが、
# 手動実行 (開発用途) でも同じ環境になるようイメージ側にも焼いておく。
# SOURCE_DATE_EPOCH=0 はジョブ実行時刻に依存させないための固定値
# (1970-01-01T00:00:00Z)。詳細は sandbox.go のコメントを参照。
ENV TZ=UTC \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    SOURCE_DATE_EPOCH=0

WORKDIR /app

# 依存インストール (lockfile 固定)
# pnpm のバージョンは mise.toml の指定 (10系) と整合させる。
# pnpm@latest は日付依存でビルド再現性が崩れるため具体バージョンに固定する。
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

# Remotion 用の Chrome Headless Shell を build 時に取得して image に焼く。
# 実行時は read-only rootfs のため /app/node_modules/.remotion への
# 書き込み（ダウンロード）が失敗する。ビルド時に済ませてしまえば
# 実行時は既存ファイルの読み取りだけで済む。
COPY ensure-browser.ts ./
RUN npx tsx ensure-browser.ts

# エントリポイントスクリプト
COPY render-entrypoint.ts tsconfig.json ./

# 非 root ユーザーで実行
# node:20-slim に UID/GID 1000 の node ユーザーが既に存在するのでそれを利用する。
# セキュリティ要件は「UID 1000 の非 root 実行」なので名前は問わない。
USER 1000:1000

ENTRYPOINT ["npx", "tsx", "render-entrypoint.ts"]
