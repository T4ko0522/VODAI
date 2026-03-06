# Go 実装手順ガイド（VODAI 制御面）

`backend-design.md` を実装に落とすための、Go 制御面の詳細手順。

---

## Scope

- Go は制御面を担当する（ジョブ作成、状態遷移ガード、再試行、キャンセル、復旧、可観測性）
- render 実行主体は `Node render-worker`
- `job_status` は `queued | running | uploading | done | failed | cancel_requested | cancelled | dlq`
- `next_run_at` を MVP 必須として扱う

---

## Step 1: プロジェクト骨格

### 1.1 ディレクトリ作成
- [x] `backend/cmd/api`
- [x] `backend/cmd/worker`（reconciler / control worker）
- [x] `backend/internal/domain/job`
- [x] `backend/internal/usecase/jobs`
- [x] `backend/internal/infra/db/postgres`
- [x] `backend/internal/infra/storage/s3`
- [x] `backend/internal/infra/external/renderworker`
- [x] `backend/internal/observability/{logger,metrics}`

### 1.2 依存導入
- [x] HTTP ルータ
- [x] Postgres ドライバ
- [x] 設定ローダ
- [x] ロガー（JSON）
- [ ] Prometheus exporter

### 1.3 起動確認
- [x] `go-api` が `/health/live`, `/health/ready` を返す
- [x] `go-worker` が空ループで起動できる

---

## Step 2: 設定と秘密情報

### 2.1 必須環境変数
- [x] `DATABASE_URL`
- [x] `MINIO_ENDPOINT`
- [x] `MINIO_ACCESS_KEY`
- [x] `MINIO_SECRET_KEY`
- [x] `MINIO_BUCKET`
- [x] `GO_SERVICE_TOKEN`（または `GO_SERVICE_TOKENS`）

### 2.2 任意環境変数
- [x] `ENV`, `LOG_LEVEL`, `API_PORT`
- [x] `CONCURRENCY`
- [x] `SHUTDOWN_TIMEOUT_SECONDS`

### 2.3 バリデーション実装
- [x] 起動時に必須項目チェック
- [x] エラー時は fail-fast
- [x] ログ出力時に secret マスキング

---

## Step 3: Domain（状態遷移）実装

### 3.1 状態遷移表をコード化
- [x] 許可遷移を 1 箇所に固定
- [x] `running/uploading -> dlq`（永久エラー）を許可
- [x] `failed -> queued`（再試行）を許可

### 3.2 エラー分類
- [x] `ERR_TRANSIENT_*`
- [x] `ERR_PERMANENT_*`
- [x] `ERR_RESOURCE_*`

### 3.3 リトライ計算
- [x] 指数バックオフ + jitter
- [x] `next_run_at` を算出して保存

---

## Step 4: Repository（Postgres）実装

### 4.1 Job Repository
- [x] `CreateJob`
- [x] `GetJob`
- [x] `UpdateStatus`（遷移ガード付き）
- [x] `RetryJob`（`attempt++`, `next_run_at` 更新）
- [x] `CancelJob`（`cancel_requested`）

### 4.2 Reconciler 用クエリ
- [x] stale lock 検出（`running` + `locked_at < now()-TTL`）
- [x] TTL 超過時の `failed/dlq` 遷移

### 4.3 監視用クエリ
- [x] queue depth（`status=queued`）
- [x] DLQ 件数（`status=dlq`）
- [x] 直近失敗率

---

## Step 5: Go API 実装（制御面）

### 5.1 エンドポイント
- [x] `POST /jobs/render`
- [x] `POST /jobs/plan`
- [x] `POST /jobs/codegen`
- [x] `GET /jobs/{jobId}`
- [x] `POST /jobs/{jobId}/cancel`
- [x] `POST /jobs/{jobId}/retry`

### 5.2 認証
- [x] `Authorization: Bearer {SERVICE_TOKEN}` を検証
- [x] 許可トークンのローテーション対応（`GO_SERVICE_TOKENS`）
- [ ] 認証失敗を WARN ログ + メトリクス反映

### 5.3 入力検証
- [ ] type ごとの `input` スキーマ検証
- [ ] 依存ID存在チェック（project_id 等）
- [ ] 不正入力は 4xx で返却

---

## Step 5.5: Next.js ↔ Go ブリッジ実装

### 5.5.1 Go クライアント（Next.js 側）
- [x] `frontend/src/app/api/v1/(lib)/go-client.ts` 新規作成
  - `goFetch(path, init?)`: `GO_BACKEND_URL` + `GO_SERVICE_TOKEN` で Go に転送
  - `toKnownStatus(status)`: Go の HTTP ステータスを `KnownHttpStatusCodeType` に変換

### 5.5.2 ジョブ投入エンドポイント
- [x] `POST /api/v1/jobs/render` → `POST /jobs/render` へ転送
- [x] `POST /api/v1/jobs/plan` → `POST /jobs/plan` へ転送
- [x] `POST /api/v1/jobs/codegen` → `POST /jobs/codegen` へ転送

### 5.5.3 ジョブ操作エンドポイント
- [x] `GET /api/v1/jobs/[jobId]` → `GET /jobs/{jobId}` へ転送
- [x] `POST /api/v1/jobs/[jobId]/cancel` → `POST /jobs/{jobId}/cancel` へ転送
- [x] `POST /api/v1/jobs/[jobId]/retry` → `POST /jobs/{jobId}/retry` へ転送

### 5.5.4 環境変数
- [x] `frontend/.env.example` に `GO_BACKEND_URL`, `GO_SERVICE_TOKEN` を追加

---

## Step 6: Go Worker 実装（reconciler / control）

### 6.1 Reconciler ループ
- [x] 30 秒間隔で stale lock 監視
- [x] 復旧時に `attempt` と `error_code` を更新
- [x] 再試行上限超過で `dlq`

### 6.2 運用タスク
- [ ] DLQ 監視ログ
- [ ] orphan job の調査ログ
- [x] graceful shutdown 時の新規処理停止

---

## Step 6.5: OpenAPI 契約整備

### 6.5.1 Public API 仕様書
- [ ] Go Backend が `openapi/internal-control/v1` を参照する仕組み

---

## Step 7: render-worker 連携

### 7.1 契約
- [ ] `render_jobs.input` 契約を固定（project_id, artifact_id, output keys 等）
- [ ] `render_outputs` 登録契約を固定
- [ ] `error_code` 体系を共有

### 7.2 実行責務の境界
- [ ] render の `running -> done/failed/dlq` 更新は render-worker が担当
- [ ] Go は遷移ルール違反を拒否
- [ ] UI からの再試行・キャンセルは常に Go API 経由

---

## Step 8: 可観測性

### 8.1 ログ
- [ ] JSON ログ（`service`, `request_id`, `job_id`, `duration_ms`）
- [ ] 失敗時に `error_code` を必須化
- [ ] secret をログに出さない

### 8.2 メトリクス
- [ ] `vodai_job_total{type,status}`
- [ ] `vodai_job_duration_seconds{type}`
- [ ] `vodai_job_queue_depth{type}`
- [ ] `vodai_job_retry_total{type,error_code}`
- [ ] `vodai_job_dlq_total{type,error_code}`
- [ ] `vodai_http_requests_total{method,path,status}`

### 8.3 アラート
- [ ] queue depth 急増
- [ ] DLQ 増加
- [ ] worker heartbeat 停止
- [ ] API 5xx 増加

---

## Step 9: テスト戦略（Go）

### 9.1 Unit
- [x] 状態遷移（許可/禁止）
- [x] バックオフ計算（`next_run_at`）
- [x] エラー分類（transient/permanent/resource）

### 9.2 Integration
- [ ] `FOR UPDATE SKIP LOCKED` 前提の競合ケース
- [ ] stale lock 回復
- [ ] retry/dlq 遷移

### 9.3 API
- [ ] 認証（成功/失敗）
- [ ] 入力検証（4xx）
- [ ] 正常系（job create/get/cancel/retry）

---

## Step 10: Definition of Done

- [ ] API 経由で render/plan/codegen ジョブが作成できる
- [ ] UI から状態確認・キャンセル・再試行ができる
- [ ] stale lock 回復が自動で動く
- [ ] `next_run_at` ベースの再試行が動く
- [ ] DLQ が可視化される
- [ ] 監視/ログで障害原因を追える

---

## Documentation Sync

- [x] Supabase migration 全件レビュー内容を `docs/design/database-design.md` に反映
- [x] `code_artifacts` の files + manifest 保存方式を migration に反映（`supabase/migrations/00016_code_artifacts_files_storage.sql`）
- [x] `code_artifacts` の未使用カラム削除を migration に反映（`supabase/migrations/00017_drop_unused_code_artifacts_columns.sql`）
- [x] `code_artifacts` の `storage_mode` / `object_key_bundle` 削除を migration に反映（`supabase/migrations/00018_drop_bundle_mode_from_code_artifacts.sql`）
- [x] editor 側の Workspace save/load API 接続完了を `docs/implementation/implementation-order.md` Phase 4.6 に同期
- [x] editor タイムライン履歴の差分方式化（undo/redo）を `docs/implementation/implementation-order.md` Step 21 に同期
- [x] editor の Object URL リーク対策を `docs/implementation/implementation-order.md` Step 22 に同期
- [x] editor の `__scratch__` 取り扱い明確化を `docs/implementation/implementation-order.md` Step 25 に同期
- [x] チャット機能 DB スキーマ作成（`supabase/migrations/00019_conversations_and_chat_messages.sql`）— `chat-design.md` Phase A
- [x] `docs/design/database-design.md` に conversations / chat_messages テーブル定義・ENUM・ER関係・作成順を追記

