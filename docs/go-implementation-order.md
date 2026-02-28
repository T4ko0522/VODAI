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

## Frontend Editor 進捗（Go 外だが実装順序の記録として）

### Remotion + Monaco Editor 統合
- [x] Step 1: Remotion Player 表示確認
- [x] Step 2: useTimelineState 復活 + MainComposition クリップ描画
- [x] Step 3: テンプレートアップロード削除 + Workspace 基盤
- [x] Step 4: Monaco エディタ統合 + ファイルアップロード
- [x] Step 5: VS Code ライクなワークスペースFS改善
- [x] Step 6: package.json 編集可能化 + CDN モジュール動的ロード（esm.sh）
- [x] Step 7: Preview 下部（timeline 領域・境界・リサイズ帯）を黒固定して accent 色を無効化
- [x] Step 8: Preview の実フレーム外（1920x1080 外）背景を黒マット固定
- [x] Step 9: Workspace Tailwind 独立化に向けた `scopeGlobalCss` テスト拡充と Vitest 実行時の `e2e/**` 除外設定
- [x] Step 10: Workspace Tailwind 独立化 — `@tailwindcss/browser` CDN 統合 + scopeGlobalCss 拡張（`:host` 対応、Tailwind Browser セットアップ/クリーンアップ）
- [x] Step 11: Workspace IndexedDB 永続化 + Tailwind v3 CDN 移行 + tailwind.config.js 編集可能化
