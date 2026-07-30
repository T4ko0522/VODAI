# 引き継ぎ: worker (Python) のデプロイ

python-worker コンテナのビルド・設定・既知のギャップ。R640 全体のデプロイは [cloudflare-tunnel-deployment-plan.md](cloudflare-tunnel-deployment-plan.md) / [handoff-closed-beta-r640.md](handoff-closed-beta-r640.md) を参照。

## 1. 構成の全体像

- python-worker は **`docker/infra/compose.prod.yml` にのみ定義** (base の `compose.yml` は redis / minio のみ、`compose.dev.yml` はポート公開のみ)。ローカル開発では worker はコンテナ化せず `just worker-dev` (`uv run vodai-job-loop`) で直接動かす。
- 起動: `sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml up -d`
- `depends_on`: redis (healthy) / minio (healthy) / minio-init (completed)
- ネットワークは `vodai-internal` のみ。**volume mount 無し・healthcheck 無し・GPU 設定無し (CPU 前提)**
- **renderworker は python-worker と無関係**。Go backend イメージ (`vodai-backend:prod`) の別バイナリ (`command: ["/app/renderworker"]`) で、docker.sock をマウントして Remotion 用 sandbox コンテナを起動する。コード共有もない。

## 2. イメージ (`worker/Dockerfile`)

- ベース: `ghcr.io/astral-sh/uv:python3.12-bookworm-slim` (rolling タグ。過去にバージョン固定タグが消えて build 失敗した経緯あり — handoff §5)
- apt で `ca-certificates ffmpeg` 導入 (ffprobe は ffmpeg 同梱)
- `uv sync --frozen --no-dev --no-install-project` → `COPY src` → `uv sync --frozen --no-dev` の 2 段 (依存レイヤーキャッシュ)
- 非 root `app` (uid 10001)、`CMD ["vodai-job-loop"]`
- `.dockerignore` が `models/` `tests/` `training/` `scripts/` `notebooks/` `gcp_service-account.json` `.env*` を除外

## 3. 既知のギャップ (後任が判断すべき点)

### 3.1 本番 Docker では FT 感情モデル v5 が使われていない

- `worker/models/emotion-ja-v5` (1.9GB, Git LFS) は `.dockerignore` で**イメージに入らず**、volume mount も無い
- そのため `compose.prod.yml:132` が `EMOTION_MODEL` のデフォルトを **audeering ベースモデル** (HF Hub から都度ダウンロード) に上書きしている
- つまり**本番の感情推論は FT v5 ではなく base モデルで動いている** (精度は v5 比で劣る)。v5 を本番投入するには「イメージに COPY する」「volume mount する」「HF private repo に上げて Hub 経由で引く」のいずれかを設計する必要がある ([models-emotion-ja.md](models-emotion-ja.md) も参照)

### 3.2 Docker で Chirp (GCP ASR) は現状動かない

- `GOOGLE_APPLICATION_CREDENTIALS` の SA JSON はイメージ非同梱・マウント無し
- closed beta は `ASR_BACKEND=voxtral` 運用なので顕在化していないが、**Chirp に切り替えるには SA JSON の secret mount 追加が必要**

### 3.3 healthcheck が無い

- コンテナは `restart: unless-stopped` のみ。ジョブループがハングしても検知されない。運用課題として認識しておくこと

## 4. 環境変数

- 本番の値は**リポジトリルートの `.env.prod`** (R640 では `/srv/vodai/.env.prod`, chmod 600) に集約し、compose の `--env-file` で渡す。テンプレートは `.env.prod.example`
- `worker/.env.example` は**ローカル CLI 実行用の最小セット** (7 キー) であり、本番の全キー一覧ではない
- `settings.py` が読む全キー: `REDIS_HOST/PORT/PASSWORD(必須)/DB`、`MINIO_ENDPOINT/ACCESS_KEY/SECRET_KEY(必須)/BUCKET/SECURE`、`ASR_BACKEND`、`MISTRAL_API_KEY` (voxtral 時必須)、`GCP_PROJECT_ID` / `GOOGLE_APPLICATION_CREDENTIALS` / `CHIRP_LOCATION/MODEL/LANGUAGE/GCS_BUCKET`、`HF_TOKEN`、`ENABLE_DIARIZATION`、`EMOTION_MODEL`、`EMOTION_DEVICE`
- **必須キーの欠落は起動時に `sys.exit(1)`** — コンテナが再起動ループする場合はまず env を疑う
- compose のデフォルトに注意:
  - `ASR_BACKEND:-voxtral` (README の記述と既定が異なる)
  - `ENABLE_DIARIZATION:-true` だが **`HF_TOKEN` が空なら強制 disable** ([worker-implicit-knowledge.md](worker-implicit-knowledge.md) §4)。closed beta はトークン空 = diarize off が意図した状態
  - `EMOTION_MODEL:-audeering/...` (§3.1)

## 5. 更新デプロイの手順 (R640)

```bash
cd /srv/vodai
git pull
cd docker/infra
sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml build python-worker
sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml up -d python-worker
# 確認
sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml logs --tail=50 python-worker
```

- ジョブ処理中の停止: SIGTERM で graceful stop する (BRPOP timeout 5 秒以内にループ脱出、処理中ジョブは完了まで待つ)。強制 kill すると処理中ジョブの結果が push されないが、Go 側のリトライで拾われる想定
- イメージタグは `WORKER_IMAGE` (デフォルト `vodai-python-worker:prod`) で差し替え可能
