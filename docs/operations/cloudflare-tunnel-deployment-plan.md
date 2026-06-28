# VODAI Closed Beta Deployment Plan (Cloudflare Tunnel 方式)

## 1. 目的とスコープ

- **目的**: VODAI の closed beta を R640 (自宅オンプレ) 上で公開する
- **公開方式**: Cloudflare Tunnel (`cloudflared`) 経由。自宅 IP は晒さない、ポート開放不要、TLS は Cloudflare が終端
- **スコープ**: `backend/` (Go) と `worker/` (Python) を Docker で起動。`frontend/` は Vercel に別途デプロイ
- **規模**: ~10 ユーザー、シングルノード、HA なし
- **対象外**: GPU 依存機能 (pyannote 話者分離 / wav2vec2 感情検出) は closed beta では disable

## 2. トポロジ

```
ユーザー
   │ HTTPS
   ▼
Cloudflare Edge (TLS 終端 / WAF / DDoS 緩和)
   │ outbound persistent tunnel (QUIC)
   ▼
R640 上の cloudflared コンテナ
   │ Docker 内部ネットワーク (vodai-internal)
   ▼
api (Go, :8081)     ← api.<domain>
minio (:9000)       ← storage.<domain>
```

- Linode VPS (`172.104.64.167`) と `wg4` は VODAI 公開には使わない (既存用途で残す)
- `frontend/` (Vercel) → `https://api.<domain>` を直接叩く

## 3. 前提条件

- R640: Ubuntu 24.04.3, Docker 29.1.3 / Compose v2 plugin, kernel 6.17
- Cloudflare: ドメイン購入済み (Registrar 経由 = Active 状態)
- Supabase プロジェクト: 既存利用 (DB 自前運用しない)
- 外部 API キー: Gemini (LLM), Mistral (Voxtral ASR) を取得済み
- ドメイン: `<domain>` をプレースホルダとして以下記述。最終的に実値に差し替え

## 4. コード調査結果 (修正が必要な箇所)

### 4.1 MinIO 署名 URL のホスト差し替え

**結論**: backend には `MINIO_PUBLIC_ENDPOINT` 相当のフラグが無い。

- 根拠: `backend/internal/renderworker/workspace.go:126` で `mc.PresignedGetObject()` を呼ぶが endpoint 上書き機構なし
- 内部の `minio:9000` がそのまま署名 URL に乗ると外部から到達不可
- **対応**: MinIO 側に `MINIO_SERVER_URL=https://storage.<domain>` を設定して MinIO 自身に外部ホスト名を吐かせる (compose.prod.yml の minio service に env 追加)

### 4.2 HF_TOKEN が必須化されている

**結論**: 空文字/None で起動時 `sys.exit(1)`。closed beta で diarization を切るには修正必須。

- 根拠: `worker/src/settings.py:154` で `_require_env("HF_TOKEN")` → `settings.py:62-68` で空時 exit
- `pyannote_diarize.py:118-122` には二重防御 (`if not hf_token` で `PermanentError`) があるが、起動前に終了するので意味なし
- **対応**: `settings.py` で `os.environ.get("HF_TOKEN")` に変更し None 許容化。あわせて `diarize=False` を強制するフラグ (`ENABLE_DIARIZATION=false`) を追加するのが筋

### 4.3 CORS は完全一致のみ・ワイルドカード非対応

**結論**: `CORS_ALLOWED_ORIGINS` はカンマ区切り、`https://*.vercel.app` のような形式は通らない。

- 根拠: `backend/internal/app/api/cors.go:51-55` でマップ完全一致チェック
- 根拠: `backend/internal/config/config.go:191-204` でカンマ split → trim
- preflight は `cors.go:39-44` で 204 即返却 (Cloudflare キャッシュとの相性問題は無さそう)
- **対応**: Vercel の本番ドメインと、preview を使いたい場合はその都度具体的に列挙する。closed beta では preview を許可しない方が安全

## 5. Phase 別タスク

### Phase 0: R640 下準備 (30 分)

```bash
# 1. 直公開テスト後片付け
sudo docker stop nginx-test            # --rm 付きで自動削除

# 2. Compose v2 確認
docker compose version                 # v2.x.x が出れば OK

# 3. docker グループ追加 (未済なら、再ログイン要)
sudo usermod -aG docker $USER

# 4. アプリ配置
sudo mkdir -p /srv/vodai
sudo chown $USER:$USER /srv/vodai
cd /srv/vodai
git clone https://github.com/T4ko0522/vodai.git .
```

### Phase 1: Cloudflare Tunnel 作成 (30 分)

1. **Zero Trust ダッシュボード**: Networks → Tunnels → **Create a tunnel**
2. Connector type: `Cloudflared`
3. Tunnel name: `vodai-prod`
4. **トンネルトークンを発行**してメモ (後で `.env.prod` に書く)
5. **Public Hostnames** タブで以下を追加:

   | Subdomain | Domain     | Service               |
   |-----------|------------|-----------------------|
   | `api`     | `<domain>` | `http://api:8081`     |
   | `storage` | `<domain>` | `http://minio:9000`   |

   - Service の URL は **Docker compose の内部 DNS 名** (`api`, `minio`) を指す
   - cloudflared コンテナを `vodai-internal` ネットワークに繋ぐので名前解決できる
6. **MinIO Console (9001) は公開しない**。叩きたいときは SSH トンネル経由

### Phase 2: compose.prod.yml 修正 (Claude 作業, 30 分)

#### 2.1 cloudflared サービス追加

```yaml
cloudflared:
  image: cloudflare/cloudflared:latest
  restart: unless-stopped
  command: tunnel --no-autoupdate run --token ${CLOUDFLARED_TOKEN:?set CLOUDFLARED_TOKEN}
  networks:
    - vodai-internal
  depends_on:
    api:
      condition: service_healthy
```

#### 2.2 minio に MINIO_SERVER_URL 追加 (署名 URL のホスト差し替え)

`compose.prod.yml` の `minio` service に以下を追加:

```yaml
minio:
  restart: unless-stopped
  environment:
    MINIO_SERVER_URL: ${MINIO_SERVER_URL:-https://storage.example.com}
  ports:
    - "${MINIO_API_BIND:-127.0.0.1}:${MINIO_API_PUBLISHED_PORT:-9000}:9000"
    - "${MINIO_CONSOLE_BIND:-127.0.0.1}:${MINIO_CONSOLE_PUBLISHED_PORT:-9001}:9001"
```

- `MINIO_SERVER_URL` を設定すると MinIO は presigned URL のホストを当該値に差し替える
- これにより `backend` 側に手を入れずに外部公開ホストの署名 URL が手に入る

### Phase 3: worker の HF_TOKEN optional 化 (Claude 作業, 30 分)

`worker/src/settings.py:154` を編集:

```python
# Before
huggingface_token=_require_env("HF_TOKEN"),

# After
huggingface_token=os.environ.get("HF_TOKEN", "") or None,
```

加えて diarization 機能フラグを追加し、token 不在時は `diarize=False` を強制する。

- ガード自体は `pyannote_diarize.py:118-122` の既存実装で完結している
- 設定ロード時点で diarize を切る方が起動ログが綺麗になる

### Phase 4: .env.prod 作成 (ユーザー作業, 30 分)

`/srv/vodai/.env.prod` (chmod 600) に以下を記入。Claude は編集しない。

| キー | 内容 | 取得元 |
|---|---|---|
| `DATABASE_URL` | Supabase Postgres URL | Supabase ダッシュボード → Database → Connection string (pooler 推奨) |
| `MINIO_ROOT_USER` | MinIO 管理者名 | 任意の文字列 |
| `MINIO_ROOT_PASSWORD` | MinIO 管理者パスワード | `openssl rand -base64 32` |
| `MINIO_ACCESS_KEY` | アプリ用 access key | 任意 (RootUser と別) |
| `MINIO_SECRET_KEY` | アプリ用 secret key | `openssl rand -base64 32` |
| `MINIO_SERVER_URL` | `https://storage.<domain>` | Cloudflare Public Hostname と同じ |
| `MINIO_BUCKET` | `vodai` | 既定値そのまま |
| `REDIS_PASSWORD` | Redis 認証 | `openssl rand -hex 32` |
| `GO_SERVICE_TOKEN` | backend 内部認証 | `openssl rand -hex 32` |
| `SUPABASE_JWT_SECRET` | Supabase JWT 検証鍵 | Supabase ダッシュボード → Settings → API → JWT Secret |
| `CORS_ALLOWED_ORIGINS` | `https://app.<domain>` (Vercel 本番のみ) | preview は許可しない (完全一致のみのため) |
| `LLM_API_KEY` | Gemini API キー | Google AI Studio |
| `LLM_CHAT_MODEL` | `gemini-2.0-flash` | 既定値そのまま |
| `LLM_CODE_MODEL` | `gemini-2.5-flash` | 既定値そのまま |
| `MISTRAL_API_KEY` | Voxtral 用 | Mistral コンソール |
| `ASR_BACKEND` | `voxtral` | 既定値そのまま |
| `HF_TOKEN` | **空文字 OK** (Phase 3 で optional 化後) | closed beta では disable |
| `CLOUDFLARED_TOKEN` | Tunnel トークン | Phase 1 で発行したもの |
| `BACKEND_IMAGE` | `vodai-backend:prod` | 既定値そのまま |
| `WORKER_IMAGE` | `vodai-python-worker:prod` | 既定値そのまま |
| `SANDBOX_IMAGE` | `vodai-render-sandbox:prod` | 既定値そのまま |

### Phase 5: スタック起動 (20 分)

```bash
cd /srv/vodai/docker/infra

# render-sandbox を先にビルド (profile build-only)
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml \
  --profile build-only build render-sandbox

# 本体起動
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml up -d --build

# 状態確認
docker compose ps
docker compose logs -f cloudflared    # トンネル接続確認
docker compose logs -f api            # /health/live が 200 になるか
```

外から疎通テスト:

```bash
curl -v https://api.<domain>/health/live
# → 200 OK が返れば end-to-end OK
```

### Phase 6: Vercel frontend と接続 (20 分)

1. Vercel ダッシュボード → Environment Variables
2. 追加:
   - `NEXT_PUBLIC_API_BASE_URL=https://api.<domain>`
3. **Redeploy**
4. ブラウザで golden path テスト:
   1. ログイン (Supabase Auth)
   2. 動画アップロード (署名 URL で MinIO `storage.<domain>` 経由)
   3. チャットで編集指示
   4. レンダリングジョブ実行
   5. 結果ダウンロード
5. DevTools Network タブで CORS / Cookie エラーが出ないか確認

### Phase 7: 運用整備 (後日 OK)

- **Cloudflare WAF**: `/api/*` にレート制限ルール (例: 100 req/min/IP)
- **動画配信モニタリング**: Cloudflare Analytics で `storage.<domain>` のトラフィックを週次確認。月 1TB 接近で警告
- **バックアップ**: `MinIO data` を cron で別ボリュームに rsync (週次)
- **監視**: 別所 (VPS 等) に uptime-kuma を立てて `https://api.<domain>/health/live` を 1 分ポーリング
- **ログローテ**: `/etc/docker/daemon.json` に以下を追加して dockerd 再起動

  ```json
  {
    "log-driver": "json-file",
    "log-opts": { "max-size": "10m", "max-file": "5" }
  }
  ```

## 6. リスクと注意点

| リスク | 影響 | 対策 |
|---|---|---|
| **Cloudflare 規約 2.8 (HTML 以外の大量転送)** | 動画 DL 過多で警告 → 規約違反 | closed beta 規模なら問題小。本番化前に R2 か直配信に逃がす |
| **Cloudflare 障害で全停止** | サービス停止 (SPOF) | closed beta では許容。SLA を明示しない |
| **MINIO_SERVER_URL の不整合** | 署名 URL がアクセス不可 | `storage.<domain>` のスペル / トレイリングスラッシュに注意 |
| **HF_TOKEN を消したまま本番化** | 話者分離が永久に無効 | beta 後の本番化チェックリストに「diarization 再有効化」を追加 |
| **CORS preview ドメイン未対応** | Vercel preview からテストできない | テスト時は preview の URL を都度 `CORS_ALLOWED_ORIGINS` に追加 |
| **renderworker の Docker socket 共有** | コンテナ脱出リスク | 既存設計 (sandbox 隔離) を維持。新規 socket 公開はしない |
| **MinIO Console (9001) 公開事故** | 管理 UI 露出 | Public Hostname には絶対追加しない。SSH トンネルで叩く |

## 7. 所要時間見積もり

| Phase | 内容 | 想定時間 |
|---|---|---|
| 0 | R640 下準備 | 30 分 |
| 1 | Cloudflare Tunnel 作成 | 30 分 |
| 2 | compose.prod.yml 修正 | 30 分 |
| 3 | worker HF_TOKEN optional 化 | 30 分 |
| 4 | .env.prod 作成 (値集め込み) | 60 分 |
| 5 | スタック起動 (build 含む) | 30 分 |
| 6 | Vercel 接続と golden path 検証 | 30 分 |
| **合計 (Phase 7 除く)** | | **約 4 時間** |
| 7 | 運用整備 | 後日 (2-3 時間) |

## 8. ロールバック手順

```bash
# スタック全停止
cd /srv/vodai/docker/infra
docker compose --env-file /srv/vodai/.env.prod \
  -f compose.yml -f compose.prod.yml down

# Cloudflare Tunnel 一時停止 (ダッシュボードから)
# Networks → Tunnels → vodai-prod → Pause

# Vercel 側で NEXT_PUBLIC_API_BASE_URL を旧値に戻す + redeploy
```

データは MinIO ボリュームに残るので、再起動で復旧可能。

## 9. 次のステップ (本番化に向けて)

- **動画配信を Cloudflare 外へ**: R2 / S3 direct or 別 VPS で MinIO 公開
- **HA 構成**: cloudflared を複数インスタンスへ (Cloudflare 側で勝手にロードバランス)
- **DB 監視**: Supabase の usage アラート設定
- **コスト試算**: `docs/operations/onprem-deployment-estimate.md` を更新

## 関連ドキュメント

- `docs/operations/onprem-deployment-estimate.md` — ハードウェア / 月額見積もり
- `docs/operations/onprem-deployment-runbook.md` — VPS+WG 方式の runbook (本ドキュメントは Cloudflare Tunnel に方針変更したが、参考として残置)
- `docs/operations/secrets.md` — シークレット管理規約
- `docker/infra/compose.prod.yml` — 本番 Compose 定義
