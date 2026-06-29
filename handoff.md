  # VODAI Closed Beta デプロイ引き継ぎ (R640 + Cloudflare Tunnel)

  ## 1. 現在地

  `docs/operations/cloudflare-tunnel-deployment-plan.md` の **Phase 5 完了 → Phase 6 進行中**。

  | Phase | 状態 |
  |---|---|
  | 0 (R640 下準備) | ✅ |
  | 1 (Cloudflare Tunnel 作成) | ✅ ただし `vodai-api.t4ko.pet` の DNS に A レコード無し (AAAA only) |
  | 2-3 (compose / worker 修正) | ✅ master にマージ済 (PR #92) |
  | 4 (`.env.prod`) | ✅ `/srv/vodai/.env.prod` chmod 600 |
  | 5 (スタック起動) | ✅ 全コンテナ running、minio-init Exit 0、cloudflared 4 接続 |
  | 6 (Vercel golden path) | 🟡 進行中。Login OK / Upload は 07:58 で 200 確認、再試行 502 を観測 |

  ## 2. R640 上の現状

  - 場所: `/srv/vodai` (clone 済)
  - 配置: `docker/infra/compose.yml` + `compose.prod.yml`
  - `.env.prod` は `/srv/vodai/.env.prod` (権限 600)
  - 起動コンテナ (`docker compose ps`):
    - `infra-api-1` (healthy) `vodai-backend:prod`
    - `infra-go-worker-1`
    - `infra-python-worker-1`
    - `infra-renderworker-1`
    - `infra-cloudflared-1`
    - `vodai-minio` (healthy)
    - `vodai-redis` (healthy)
    - `minio-init` は Exited 0 で消えてる

  ### MinIO ホスト公開ポート (`bsc` プロセスが 9000 占有のためずらした)

  MINIO_API_PUBLISHED_PORT=19000
  MINIO_CONSOLE_PUBLISHED_PORT=19001

  コンテナ内部は `minio:9000` のまま、cloudflared → minio:9000 (内部 DNS) で疎通。

  ### 手動で当てたパッチ (R640 ローカル only、commit 未反映)

  - 無し (compose.prod.yml の minio-init は master 側に取り込み済 → R640 に pull 済)
  - ただし git pull 前に `sudo sed -i 's|0.11.3-python3.12-bookworm-slim|python3.12-bookworm-slim|' worker/Dockerfile` を当てた可能性あり → master と同等なので git pull で衝突無し

  ## 3. 公開ホスト名

  - Cloudflare Tunnel name: `vodai-prod`
  - Public Hostnames:
    - `vodai-api.t4ko.pet` → `http://api:8081`
    - `vodai-storage.t4ko.pet` → `http://minio:9000`
  - Vercel: `https://vodai.vercel.app`

  ### 既知の DNS 問題

  `vodai-api.t4ko.pet` は **AAAA のみ返って A 無し**。これは Cloudflare ダッシュボードの DNS Records で確認要。CNAME → `<tunnel-uuid>.cfargotunnel.com` Proxied (オレンジ雲) になっているべき。Vercel edge は dual-stack なので
  production 経路は動くが、ローカル curl テスト不可。

  ## 4. アーキテクチャの要点 (なぜここでハマるか)

  - **ブラウザ → Next.js (`/api/v1/*` 相対パス) → Vercel server-side `go-bridge.ts` → Go backend** という経路。ブラウザは Go backend を直接叩かない。
  - **ブラウザ → MinIO 直 (presigned URL)** は `vodai-storage.t4ko.pet` 経由。これは A レコード必須。
  - `vodai-api.t4ko.pet` は Vercel からだけ叩かれるので IPv6 only でも production 動く (debug curl は落ちる)。

  ## 5. デプロイ中に発覚した不具合と対処

  ### 解決済 (master にマージ済)

  1. **uv image tag**: `ghcr.io/astral-sh/uv:0.11.3-python3.12-bookworm-slim` 不在 → `python3.12-bookworm-slim` (rolling) に変更 (PR #93)
  2. **minio-init command の YAML 折りたたみ**: compose v5 が `command: >` を空白 split + `&&` 行落としで mc 無引数起動 → list 形式単一要素に変更 (PR #94)
  3. **minio-init で app user 未作成**: `MINIO_ACCESS_KEY=vodai-app` が MinIO に存在しないため 500。`mc admin user add` + `mc admin policy attach readwrite` を minio-init 末尾に追加 (commit `32eb95b`, master に取り込み済)

  ### 未マージ (ローカル laptop の `fix/minio-init-app-user` ブランチに commit 済)

  1fdbdbc fix(backend): audit_logs.diff の []byte 送信を string に変えて jsonb キャストを成功させる

  - 内容: `backend/internal/infra/db/postgres/audit_log_repository.go` の `rawOrNil` の戻り値を `[]byte` → `string(b)` へ
  - 原因: pgx が `[]byte` を bytea OID で送るため `COALESCE($6, '{}'::jsonb)` が `invalid input syntax for type json (SQLSTATE 22P02)` で落ちていた
  - 影響: API 操作自体は 200 で完了するが、`audit_logs` への書き込みだけ落ちて WARN ログが残る
  - 緊急度: 低 (closed beta 動作には影響なし。監査証跡が欠落するので merge は近いうちに)

  ### 一時手動対応 (master に同等修正済なので clean rebuild すれば不要)

  R640 で 1 回だけ実行:
  ```bash
  sudo docker run --rm --network vodai-internal --env-file /srv/vodai/.env.prod \
    --entrypoint /bin/sh minio/mc:RELEASE.2025-08-13T08-35-41Z \
    -c 'mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" && mc admin user add local "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY" && mc admin policy attach local readwrite --user "$MINIO_ACCESS_KEY"'

  6. .env.prod の要確認項目

  ユーザ側で記入済の値で 動作 NG な疑い濃厚 なもの:

  ┌────────────────┬───────────────────────────────────┬──────────────────────────────────────────────────────────────────────────────────────────────────────┬──────────────────────────────────────────────────────────────────────┐
  │      キー      │               現値                │                                                 問題                                                 │                                 正解                                 │
  ├────────────────┼───────────────────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────────────────────────────────────────┤
  │ LLM_API_KEY    │ ./worker/gcp_service-account.json │ これはファイルパス。Gemini API キー文字列ではない                                                    │ Google AI Studio (https://aistudio.google.com/apikey) で取得した     │
  │                │                                   │                                                                                                      │ AIzaSy...                                                            │
  ├────────────────┼───────────────────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────────────────────────────────────────┤
  │ LLM_CHAT_MODEL │ gemini-3.0-flash                  │ 知る限り存在しない                                                                                   │ gemini-2.0-flash                                                     │
  ├────────────────┼───────────────────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────────────────────────────────────────┤
  │ LLM_CODE_MODEL │ gemini-3.5-flash                  │ 知る限り存在しない                                                                                   │ gemini-2.5-flash                                                     │
  ├────────────────┼───────────────────────────────────┼──────────────────────────────────────────────────────────────────────────────────────────────────────┼──────────────────────────────────────────────────────────────────────┤
  │ HF_TOKEN       │ 実トークン入り                    │ ENABLE_DIARIZATION=false が勝つので diarization は disable。意図通りだが本番化時に flag を true      │ —                                                                    │
  │                │                                   │ に戻し忘れ要注意                                                                                     │                                                                      │
  └────────────────┴───────────────────────────────────┴──────────────────────────────────────────────────────────────────────────────────────────────────────┴──────────────────────────────────────────────────────────────────────┘

  → Phase 6 のチャット動作テストで LLM 呼び出しが 404/401 で落ちるはず。先に直すのが省手数。

  7. Vercel 設定

  vodai.vercel.app (Vercel default ドメイン) で稼働中。Environment Variables に以下が必要:

  ┌─────────────────────────────────────┬─────────────────────────────────┐
  │                 Key                 │              Value              │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ GO_BACKEND_URL                      │ https://vodai-api.t4ko.pet      │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ GO_SERVICE_TOKEN                    │ (R640 .env.prod と同じ)         │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ MINIO_ENDPOINT                      │ https://vodai-storage.t4ko.pet  │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ MINIO_PUBLIC_URL                    │ https://vodai-storage.t4ko.pet  │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ MINIO_BUCKET                        │ vodai                           │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ MINIO_ACCESS_KEY / MINIO_SECRET_KEY │ R640 と同値                     │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ MINIO_REGION                        │ us-east-1                       │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ NEXT_PUBLIC_STORAGE_ORIGIN          │ https://vodai-storage.t4ko.pet  │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ NEXT_PUBLIC_APP_URL                 │ https://vodai.vercel.app        │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ DATABASE_URL                        │ R640 と同じ Supabase pooler URL │
  ├─────────────────────────────────────┼─────────────────────────────────┤
  │ Supabase 4 つ                       │ 既設定済 (login 動作)           │
  └─────────────────────────────────────┴─────────────────────────────────┘

  env 変更後は Redeploy 必須。

  8. golden path 検証 (Phase 6) の次のステップ

  ┌─────┬────────────────────────┬──────────────────────────────────────────────────────────────┐
  │  #  │       アクション       │                         検証ポイント                         │
  ├─────┼────────────────────────┼──────────────────────────────────────────────────────────────┤
  │ 1   │ ✅ ログイン (Supabase) │ 通過済                                                       │
  ├─────┼────────────────────────┼──────────────────────────────────────────────────────────────┤
  │ 2   │ 🟡 動画アップロード    │ 07:58 で 200 確認、再試行 502。要再現確認                    │
  ├─────┼────────────────────────┼──────────────────────────────────────────────────────────────┤
  │ 3   │ ⏳ チャットで編集指示  │ LLM_API_KEY を正しい Gemini キーに直してから                 │
  ├─────┼────────────────────────┼──────────────────────────────────────────────────────────────┤
  │ 4   │ ⏳ レンダリング        │ renderworker が job を取って sandbox で remotion render する │
  ├─────┼────────────────────────┼──────────────────────────────────────────────────────────────┤
  │ 5   │ ⏳ 結果 DL             │ presigned URL で vodai-storage.t4ko.pet から取得             │
  └─────┴────────────────────────┴──────────────────────────────────────────────────────────────┘

  9. 困った時の確認コマンド (R640)

  cd /srv/vodai/docker/infra

  # 状態

  9. 困った時の確認コマンド (R640)
  │ 5   │ ⏳ 結果 DL             │ presigned URL で vodai-storage.t4ko.pet から取得             │
  └─────┴────────────────────────┴──────────────────────────────────────────────────────────────┘

  9. 困った時の確認コマンド (R640)

  cd /srv/vodai/docker/infra

  # 状態
  sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml ps

  # ログ (api / cloudflared / python-worker / renderworker / go-worker)
  sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml logs --tail=100 api
  sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml logs --tail=100 cloudflared

  # requestId で絞り込み (Vercel ログから ID を拾って R640 ログを grep)
  sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml logs api | grep "<request-id>"

  # 再起動
  sudo docker compose --env-file /srv/vodai/.env.prod -f compose.yml -f compose.prod.yml restart <service>

  10. Vercel 側のログ参照

  https://vercel.com/<team>/vodai/logs から最新 deploy の Runtime Logs。エラーオブジェクトが {} でシリアライズされる箇所があるので Error.message を見るには Vercel の Function Logs (生の stderr) 経由が必要。

  11. 注意点 (compose v5 / Docker Engine 29.x の罠)

  - docker compose v2 plugin がデフォルトで入らない (Ubuntu リポは不持有) → Docker 公式 apt から docker-compose-plugin を入れる必要あり
  - command: > (YAML 折りたたみ) は v5 で argv split されるので list 形式の単一要素で書く
  - Docker daemon のデフォルト DNS は systemd-resolved (127.0.0.53) のせいでビルドコンテナから外部解決できない → /etc/docker/daemon.json に {"dns":["1.1.1.1","8.8.8.8"],...} 必須

  12. リポジトリ状況

  - Origin: https://github.com/T4ko0522/VODAI (旧 t4ko0522/vodai から移動済)
  - master HEAD: 32eb95b (minio-init で app user 作成)
  - マージ済 PR: #92 (Phase 2/3), #93 (uv tag), #94 (minio-init list 形式)
  - ローカル laptop の未 push ブランチ: fix/minio-init-app-user に 1fdbdbc (audit_logs jsonb fix) のみ未マージ
