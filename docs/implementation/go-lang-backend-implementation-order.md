# Go 実装手順ガイド（VODAI 制御面）

設計方針は `docs/design/go-lang-backend.md` を参照。

**最終同期**: 2026-03-20

---

## Scope

- Go は制御面を担当する（ジョブ作成、状態遷移ガード、再試行、キャンセル、復旧、可観測性）
- render 実行主体は `Node render-worker`
- `job_status` は `queued | running | uploading | done | failed | cancel_requested | cancelled | dlq`
- `next_run_at` を MVP 必須として扱う

---

## 完了済み

| Step | 内容 |
|------|------|
| **1. プロジェクト骨格** | cmd/api, cmd/worker, domain/job, infra/db/postgres, observability/logger。ヘルスチェック（live + ready）動作確認 |
| **2. 設定と秘密情報** | 全必須/任意環境変数、起動時バリデーション（fail-fast）、secret マスキング |
| **3. Domain（状態遷移）** | 許可遷移表のコード化、ERR_TRANSIENT/PERMANENT/RESOURCE 分類、指数バックオフ + jitter |
| **4. Repository（Postgres）** | CreateJob, GetJob, UpdateStatus（遷移ガード付き）, RetryJob, CancelJob。stale lock 検出、監視クエリ（queue depth, DLQ 件数, 失敗率） |
| **5. Go API** | 全エンドポイント実装（render/plan/codegen/cancel/retry）、SERVICE_TOKEN 認証 + ローテーション対応 |
| **5.5. Next.js ブリッジ** | go-client.ts（goFetch + toKnownStatus）、全ジョブ投入/操作エンドポイントの転送 |
| **6. Reconciler** | 30秒間隔 stale lock 監視、attempt + error_code 更新、再試行上限超過 → dlq、graceful shutdown |
| **9.1 Unit テスト** | 状態遷移（許可/禁止）、バックオフ計算、エラー分類 |

---

## 残タスク

### Step 5 残り: 入力検証

- [ ] type ごとの `input` スキーマ検証
- [ ] 依存ID存在チェック（project_id 等）
- [ ] 不正入力は 4xx で返却

### Step 6 残り: 運用タスク

- [ ] DLQ 監視ログ
- [ ] orphan job の調査ログ
- [ ] 認証失敗を WARN ログ + メトリクス反映

### Step 7: render-worker 連携

- [ ] `render_jobs.input` 契約を固定（project_id, artifact_id, output keys 等）
- [ ] `render_outputs` 登録契約を固定
- [ ] `error_code` 体系を共有
- [ ] render の `running -> done/failed/dlq` 更新は render-worker が担当
- [ ] Go は遷移ルール違反を拒否
- [ ] UI からの再試行・キャンセルは常に Go API 経由

### Step 8: 可観測性

- [ ] Prometheus exporter 導入
- [ ] JSON 構造化ログ（`service`, `request_id`, `job_id`, `duration_ms`）
- [ ] 失敗時に `error_code` を必須化
- [ ] メトリクス: `vodai_job_total`, `vodai_job_duration_seconds`, `vodai_job_queue_depth`, `vodai_job_retry_total`, `vodai_job_dlq_total`, `vodai_http_requests_total`
- [ ] アラート: queue depth 急増、DLQ 増加、worker heartbeat 停止、API 5xx 増加

### Step 9 残り: テスト

- [ ] 統合テスト: `FOR UPDATE SKIP LOCKED` 競合、stale lock 回復、retry/dlq 遷移
- [ ] API テスト: 認証（成功/失敗）、入力検証（4xx）、正常系（CRUD）

---

## Definition of Done

- [ ] API 経由で render/plan/codegen ジョブが作成できる
- [ ] UI から状態確認・キャンセル・再試行ができる
- [ ] stale lock 回復が自動で動く
- [ ] `next_run_at` ベースの再試行が動く
- [ ] DLQ が可視化される
- [ ] 監視/ログで障害原因を追える
