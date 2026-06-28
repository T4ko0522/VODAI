# オンプレデプロイ Runbook (Docker + WireGuard)

最終更新: 2026-06-26

サーバー (Linux, Docker 稼働可) がすでに手元にある前提で、`backend/` + `worker/` を Docker で起動し、WireGuard 経由で Vercel (frontend) から到達できるようにするまでの手順をまとめたもの。

## 0. トポロジ

```
[User Browser] ──HTTPS──▶ [Vercel frontend]
                                │ HTTPS (api.vodai.example.com)
                                ▼
                       ┌─────────────────┐
                       │ VPS (edge)      │  ← グローバル IPv4
                       │  - Caddy (TLS)  │
                       │  - WireGuard srv│
                       └────────┬────────┘
                                │ WireGuard (10.13.13.0/24)
                                ▼
                       ┌─────────────────┐
                       │ On-Prem サーバー │  ← NAT/動的 IP でも OK
                       │  - Docker       │
                       │  - vodai stack  │
                       │  (api/worker/   │
                       │   renderworker/ │
                       │   redis/minio)  │
                       └─────────────────┘
                                │ HTTPS (out)
                                ▼
                  [Supabase / Mistral / Gemini]
```

- VPS は **TLS 終端と固定エンドポイント役**。1 vCPU / 1 GB RAM で足りる (Vultr/Linode/Hetzner ¥500〜1,500/月)。
- WireGuard はオンプレ → VPS の **アウトバウンド接続**で張るので、自宅回線が NAT 配下でも穴あけ不要。
- Vercel frontend は `api.vodai.example.com` だけ見える。中身がどこにあるかは隠蔽される。

## 1. オンプレサーバーの初期セットアップ

### 1.1 OS / カーネル

- Ubuntu Server 24.04 LTS or Debian 12 推奨 (kernel 5.15+ で WireGuard 内蔵)
- swap を最低 8 GB 確保 (Remotion sandbox の OOM 回避用)

```bash
sudo apt update && sudo apt -y upgrade
sudo apt -y install ca-certificates curl gnupg ufw fail2ban unattended-upgrades htop jq
sudo timedatectl set-timezone Asia/Tokyo
```

### 1.2 Docker / Compose v2

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER
# 一度ログアウト/再ログイン
docker compose version   # v2.x が出れば OK
```

### 1.3 ファイアウォール (UFW)

オンプレ側は **WireGuard (51820/udp) のアウトバウンドだけ通せれば良い**。インバウンドは SSH のみ。

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw enable
```

### 1.4 ディレクトリレイアウト

```bash
sudo mkdir -p /srv/vodai
sudo chown $USER:$USER /srv/vodai
cd /srv/vodai
git clone https://github.com/T4ko0522/vodai.git .
```

データ用ディレクトリは `/srv/vodai-data/` に分離して named volume の bind に当てると、後で `docker compose down -v` をやらかしてもデータが残る:

```bash
sudo mkdir -p /srv/vodai-data/{minio,redis,renderworker-tmp}
sudo chown -R $USER:$USER /srv/vodai-data
```

## 2. WireGuard トンネル (VPS ↔ オンプレ)

### 2.1 VPS 側 (サーバーロール)

```bash
sudo apt -y install wireguard
umask 077
wg genkey | tee /etc/wireguard/privkey | wg pubkey > /etc/wireguard/pubkey
```

`/etc/wireguard/wg0.conf`:

```ini
[Interface]
Address    = 10.13.13.1/24
ListenPort = 51820
PrivateKey = <VPS_PRIVKEY>

# IP forwarding を有効化
PostUp   = sysctl -w net.ipv4.ip_forward=1
PostUp   = iptables -A FORWARD -i wg0 -j ACCEPT
PostUp   = iptables -A FORWARD -o wg0 -j ACCEPT
PostDown = iptables -D FORWARD -i wg0 -j ACCEPT
PostDown = iptables -D FORWARD -o wg0 -j ACCEPT

# オンプレ側
[Peer]
PublicKey  = <ONPREM_PUBKEY>
AllowedIPs = 10.13.13.2/32
```

```bash
sudo ufw allow 51820/udp
sudo systemctl enable --now wg-quick@wg0
sudo wg show
```

### 2.2 オンプレ側 (クライアントロール)

```bash
sudo apt -y install wireguard
umask 077
wg genkey | tee /etc/wireguard/privkey | wg pubkey > /etc/wireguard/pubkey
```

`/etc/wireguard/wg0.conf`:

```ini
[Interface]
Address    = 10.13.13.2/24
PrivateKey = <ONPREM_PRIVKEY>

[Peer]
PublicKey           = <VPS_PUBKEY>
Endpoint            = vps.vodai.example.com:51820
# VPS 経由でフルトンネルしたくないので、wg サブネットだけ流す
AllowedIPs          = 10.13.13.0/24
PersistentKeepalive = 25
```

```bash
sudo systemctl enable --now wg-quick@wg0
ping 10.13.13.1   # VPS 側に通れば OK
```

### 2.3 公開鍵交換チェックリスト

- [ ] VPS の `pubkey` をオンプレの `[Peer].PublicKey` に貼った
- [ ] オンプレの `pubkey` を VPS の `[Peer].PublicKey` に貼った
- [ ] 両方の `/etc/wireguard/privkey` は `chmod 600` で root only
- [ ] privkey は **絶対に Git に入れない**

## 3. VPS 側 リバースプロキシ + TLS (Caddy)

WireGuard 経由でオンプレの `10.13.13.2:8081` を `https://api.vodai.example.com` として公開する。

### 3.1 DNS

- `api.vodai.example.com` を VPS のグローバル IP に A レコード
- TTL は短め (300s)

### 3.2 Caddy

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

`/etc/caddy/Caddyfile`:

```caddy
api.vodai.example.com {
    encode zstd gzip

    # SSE 用にタイムアウトを長めに
    reverse_proxy 10.13.13.2:8081 {
        transport http {
            response_header_timeout 10m
            read_timeout            10m
        }
    }

    # Vercel からだけ受ける
    @notvercel {
        not header Origin https://*.vodai.example.com
        not header Origin https://*.vercel.app
        path /api/*
    }
    # 必要なら handle @notvercel respond 403

    log {
        output file /var/log/caddy/api.log
    }
}
```

```bash
sudo systemctl reload caddy
curl -i https://api.vodai.example.com/health/live
```

### 3.3 VPS 側 UFW

```bash
sudo ufw default deny incoming
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 51820/udp
sudo ufw enable
```

## 4. vodai スタックのデプロイ (オンプレ側)

`docker/infra/compose.prod.yml` を使う。

### 4.1 .env を用意

`/srv/vodai/.env.prod` (`.env.example` をベースに):

```dotenv
# --- DB (Supabase) ---
DATABASE_URL=postgres://postgres:...@db.xxx.supabase.co:5432/postgres?sslmode=require
SUPABASE_JWT_SECRET=...

# --- MinIO ---
MINIO_ROOT_USER=vodai-admin
MINIO_ROOT_PASSWORD=<48 文字以上ランダム>
MINIO_ACCESS_KEY=<同上>
MINIO_SECRET_KEY=<別ランダム>
MINIO_BUCKET=vodai
MINIO_ENDPOINT=minio:9000
MINIO_SANDBOX_ENDPOINT=minio:9000

# --- Redis ---
REDIS_PASSWORD=<32 文字以上ランダム>

# --- Service token (Go ↔ Worker 間 RPC) ---
GO_SERVICE_TOKEN=<32 文字以上ランダム>

# --- LLM ---
LLM_ENDPOINT=https://generativelanguage.googleapis.com/v1beta/openai
LLM_API_KEY=<Gemini API key>
LLM_CHAT_MODEL=gemini-2.0-flash
LLM_CODE_MODEL=gemini-2.5-flash

# --- ASR (closed beta: Voxtral 主系) ---
ASR_BACKEND=voxtral
MISTRAL_API_KEY=...
HF_TOKEN=hf_...      # pyannote 抜き構成でも config 上必須なら dummy 可

# --- CORS / 公開 URL ---
CORS_ALLOWED_ORIGINS=https://vodai.example.com,https://*.vercel.app
ENV=production
LOG_LEVEL=info
CONCURRENCY=2

# --- API バインド ---
# Caddy が WireGuard 経由で叩くので 10.13.13.2 にバインド
API_BIND=10.13.13.2
API_PUBLISHED_PORT=8081
API_PORT=8081

# MinIO は外に出さない (Caddy 経由で署名 URL 配信したいなら別途プロキシ)
MINIO_API_BIND=127.0.0.1
MINIO_CONSOLE_BIND=127.0.0.1

# --- RenderWorker ---
RENDERWORKER_TMP_DIR=/srv/vodai-data/renderworker-tmp
SANDBOX_MEMORY=4294967296
SANDBOX_CPUS=2000000000
```

権限:

```bash
chmod 600 /srv/vodai/.env.prod
```

### 4.2 イメージのビルド (初回)

```bash
cd /srv/vodai/docker/infra
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml build

# sandbox は profile build-only なので明示
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml --profile build-only build render-sandbox
```

### 4.3 起動

```bash
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml up -d
docker compose ps
docker compose logs -f api
```

### 4.4 動作確認 (オンプレ → VPS → 外)

```bash
# オンプレ内から API
curl -i http://10.13.13.2:8081/health/live

# VPS から WireGuard 経由
ssh vps "curl -i http://10.13.13.2:8081/health/live"

# 外から Caddy 経由
curl -i https://api.vodai.example.com/health/live
```

## 5. Vercel frontend との接続

### 5.1 環境変数

Vercel プロジェクトで:

| Key | Value |
|---|---|
| `NEXT_PUBLIC_API_BASE_URL` | `https://api.vodai.example.com` |
| `BACKEND_INTERNAL_URL` | `https://api.vodai.example.com` (SSR から叩く先) |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | Supabase の値 |

### 5.2 CORS

オンプレ側 `.env.prod` の `CORS_ALLOWED_ORIGINS` に Vercel の本番ドメインと preview ドメインを入れる:

```dotenv
CORS_ALLOWED_ORIGINS=https://vodai.example.com,https://vodai-git-main-<team>.vercel.app
```

`*.vercel.app` は preview URL がドメインごと変わるので、ワイルドカードを受けるか、`api.vodai.example.com` 自体に basic auth を別途かけるかを選ぶ。

## 6. MinIO への動画アップロード経路

frontend からの動画アップロードは **presigned URL** で MinIO に直 PUT する。オンプレ MinIO はインターネット直公開していないので、Caddy で別ホスト名を立てる:

```caddy
storage.vodai.example.com {
    reverse_proxy 10.13.13.2:9000 {
        transport http {
            read_timeout 30m   # 大きい動画の PUT
        }
    }
}
```

オンプレ側 compose の `MINIO_API_BIND` を `10.13.13.2` に変更:

```dotenv
MINIO_API_BIND=10.13.13.2
MINIO_API_PUBLISHED_PORT=9000
```

backend が署名 URL を作るときの公開エンドポイントを指定:

```dotenv
MINIO_PUBLIC_ENDPOINT=storage.vodai.example.com
MINIO_USE_SSL=true
```

(`backend/internal/...` 側で `MINIO_PUBLIC_ENDPOINT` を見て URL 署名するロジックがあるか要確認。なければ実装追加が必要)

## 7. 運用

### 7.1 ログ

```bash
# サービス別
docker compose logs -f api
docker compose logs -f go-worker
docker compose logs -f renderworker
docker compose logs -f python-worker

# 直近 1h
docker compose logs --since 1h api
```

`/etc/docker/daemon.json` でログローテーション:

```json
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "100m",
    "max-file": "5"
  }
}
```

```bash
sudo systemctl restart docker
```

### 7.2 バックアップ

- **MinIO**: 毎日 `mc mirror` で Backblaze B2 等にオフサイト同期

  ```bash
  docker run --rm --network host \
    -e MC_HOST_local="http://${MINIO_ROOT_USER}:${MINIO_ROOT_PASSWORD}@10.13.13.2:9000" \
    -e MC_HOST_b2="https://${B2_KEY}:${B2_SECRET}@s3.us-west-002.backblazeb2.com" \
    minio/mc mirror --overwrite --remove local/vodai b2/vodai-backup
  ```

  cron で日次:

  ```cron
  15 3 * * * /usr/local/bin/vodai-backup.sh >> /var/log/vodai-backup.log 2>&1
  ```

- **Postgres**: Supabase 任せ (PITR が有効なプランか確認)
- **.env.prod**: 暗号化して 1Password / Bitwarden に保管 (Git に絶対入れない)

### 7.3 アップデート

```bash
cd /srv/vodai
git pull
cd docker/infra
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml build
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml up -d
docker image prune -f
```

zero-downtime が要るなら `--no-deps --build` でサービス単位で順次再起動。

### 7.4 監視 (最小)

- `uptime-kuma` を VPS に Docker で立てて `https://api.vodai.example.com/health/live` を 1 分間隔監視
- 通知は Discord / Slack webhook

```bash
docker run -d --restart=always -p 127.0.0.1:3001:3001 \
  -v uptime-kuma:/app/data --name uptime-kuma louislam/uptime-kuma:1
```

Caddy で `status.vodai.example.com` として公開。

### 7.5 セキュリティ最低ライン

- [ ] SSH は鍵認証のみ、`PasswordAuthentication no`
- [ ] `fail2ban` で SSH brute force 対策
- [ ] `unattended-upgrades` でセキュリティパッチ自動適用
- [ ] Docker daemon を TCP で公開しない (socket だけ)
- [ ] `.env.prod` は `chmod 600`、所有者は deploy ユーザー
- [ ] Supabase JWT secret / Gemini API key は 180 日でローテーション
- [ ] WireGuard private key は両端どちらも `chmod 600`
- [ ] MinIO bucket は anonymous none を確認 (`mc anonymous get local/vodai`)

## 8. 初回デプロイチェックリスト

- [ ] オンプレ: Docker / Compose v2 動作
- [ ] オンプレ: `/srv/vodai-data/` ディレクトリ作成
- [ ] VPS: WireGuard サーバー起動、UFW 443/80/22/51820 開放
- [ ] オンプレ: WireGuard クライアント起動、`ping 10.13.13.1` 通る
- [ ] DNS: `api.vodai.example.com` → VPS IP
- [ ] DNS: `storage.vodai.example.com` → VPS IP
- [ ] VPS: Caddy で `api.*` の TLS 証明書取得済み
- [ ] オンプレ: `.env.prod` 作成、`chmod 600`
- [ ] オンプレ: `docker compose ... up -d` 成功、`docker compose ps` で全部 healthy
- [ ] 外: `curl https://api.vodai.example.com/health/live` 200 が返る
- [ ] Vercel: 環境変数設定、preview デプロイで login/upload テスト
- [ ] Supabase: RLS が production 想定で有効
- [ ] バックアップ cron 投入、手動で一度 `mc mirror` を走らせて確認
- [ ] uptime-kuma 監視通知が発火することをテスト

## 9. ロールバック

```bash
cd /srv/vodai
git log --oneline -n 5
git checkout <前の安定タグ>
cd docker/infra
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml up -d --build
```

DB スキーマ変更が絡む場合は `docs/operations/migration-rollback.md` を参照し、down script を当ててから revert。

## 10. TODO

- [ ] `MINIO_PUBLIC_ENDPOINT` 相当の実装が backend 側にあるか確認、無ければ追加
- [ ] preview Vercel ドメインのワイルドカード CORS をどう扱うか決定
- [ ] uptime-kuma の Discord webhook 設定
- [ ] HF_TOKEN を closed beta では不要にする (pyannote / wav2vec2 を完全 disable する起動フラグ追加)
- [ ] SANDBOX_NETWORK (`vodai-sandbox`) を docker network create する初回手順を `Makefile` か `just` に組み込み
