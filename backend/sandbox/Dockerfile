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

WORKDIR /app

# 依存インストール (lockfile 固定)
RUN corepack enable && corepack prepare pnpm@latest --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

# エントリポイントスクリプト
COPY render-entrypoint.ts tsconfig.json ./

# 非 root ユーザーで実行
RUN groupadd -g 1000 sandbox && useradd -u 1000 -g sandbox -m sandbox
USER 1000:1000

ENTRYPOINT ["npx", "tsx", "render-entrypoint.ts"]
