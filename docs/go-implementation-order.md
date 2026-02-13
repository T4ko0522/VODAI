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
- [ ] `backend-go/cmd/api`
- [ ] `backend-go/cmd/worker`（reconciler / control worker）
- [ ] `backend-go/internal/domain/job`
- [ ] `backend-go/internal/usecase/jobs`
- [ ] `backend-go/internal/infra/db/postgres`
- [ ] `backend-go/internal/infra/storage/s3`
- [ ] `backend-go/internal/infra/external/renderworker`
- [ ] `backend-go/internal/observability/{logger,metrics}`

### 1.2 依存導入
- [ ] HTTP ルータ
- [ ] Postgres ドライバ
- [ ] 設定ローダ
- [ ] ロガー（JSON）
- [ ] Prometheus exporter

### 1.3 起動確認
- [ ] `go-api` が `/health/live`, `/health/ready` を返す
- [ ] `go-worker` が空ループで起動できる

---

## Step 2: 設定と秘密情報

### 2.1 必須環境変数
- [ ] `DATABASE_URL`
- [ ] `MINIO_ENDPOINT`
- [ ] `MINIO_ACCESS_KEY`
- [ ] `MINIO_SECRET_KEY`
- [ ] `MINIO_BUCKET`
- [ ] `GO_SERVICE_TOKEN`（または `GO_SERVICE_TOKENS`）

### 2.2 任意環境変数
- [ ] `ENV`, `LOG_LEVEL`, `API_PORT`
- [ ] `CONCURRENCY`
- [ ] `SHUTDOWN_TIMEOUT_SECONDS`

### 2.3 バリデーション実装
- [ ] 起動時に必須項目チェック
- [ ] エラー時は fail-fast
- [ ] ログ出力時に secret マスキング

---

## Step 3: Domain（状態遷移）実装

### 3.1 状態遷移表をコード化
- [ ] 許可遷移を 1 箇所に固定
- [ ] `running/uploading -> dlq`（永久エラー）を許可
- [ ] `failed -> queued`（再試行）を許可

### 3.2 エラー分類
- [ ] `ERR_TRANSIENT_*`
- [ ] `ERR_PERMANENT_*`
- [ ] `ERR_RESOURCE_*`

### 3.3 リトライ計算
- [ ] 指数バックオフ + jitter
- [ ] `next_run_at` を算出して保存

---

## Step 4: Repository（Postgres）実装

### 4.1 Job Repository
- [ ] `CreateJob`
- [ ] `GetJob`
- [ ] `UpdateStatus`（遷移ガード付き）
- [ ] `RetryJob`（`attempt++`, `next_run_at` 更新）
- [ ] `CancelJob`（`cancel_requested`）

### 4.2 Reconciler 用クエリ
- [ ] stale lock 検出（`running` + `locked_at < now()-TTL`）
- [ ] TTL 超過時の `failed/dlq` 遷移

### 4.3 監視用クエリ
- [ ] queue depth（`status=queued`）
- [ ] DLQ 件数（`status=dlq`）
- [ ] 直近失敗率

---

## Step 5: Go API 実装（制御面）

### 5.1 エンドポイント
- [ ] `POST /jobs/render`
- [ ] `POST /jobs/plan`
- [ ] `POST /jobs/codegen`
- [ ] `GET /jobs/{jobId}`
- [ ] `POST /jobs/{jobId}/cancel`
- [ ] `POST /jobs/{jobId}/retry`

### 5.2 認証
- [ ] `Authorization: Bearer {SERVICE_TOKEN}` を検証
- [ ] 許可トークンのローテーション対応（`GO_SERVICE_TOKENS`）
- [ ] 認証失敗を WARN ログ + メトリクス反映

### 5.3 入力検証
- [ ] type ごとの `input` スキーマ検証
- [ ] 依存ID存在チェック（project_id 等）
- [ ] 不正入力は 4xx で返却

---

## Step 6: Go Worker 実装（reconciler / control）

### 6.1 Reconciler ループ
- [ ] 30 秒間隔で stale lock 監視
- [ ] 復旧時に `attempt` と `error_code` を更新
- [ ] 再試行上限超過で `dlq`

### 6.2 運用タスク
- [ ] DLQ 監視ログ
- [ ] orphan job の調査ログ
- [ ] graceful shutdown 時の新規処理停止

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
- [ ] 状態遷移（許可/禁止）
- [ ] バックオフ計算（`next_run_at`）
- [ ] エラー分類（transient/permanent/resource）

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
