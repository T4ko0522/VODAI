# 20. 観測性 — 構造化ログ / Prometheus / usage_events / audit_logs / Billing UI

**上位**: [00-overview.md](00-overview.md)
**対象タスク**: T-14 / T-15 / T-16a / T-16b / T-17
**スコープ**: M2 着手分。M3 で扱う `T-24 (感情検出 / ASR レイテンシ)` 等は本ドキュメントの拡張ポイントとして示唆のみ。

---

## 0. このドキュメントが扱う範囲

5 つのタスクをまとめて扱うが、共通の核心は「**Go backend に観測性レイヤーを横断的に追加する**」こと。すべて Go 側で完結し、Python worker と frontend は影響を受けない (T-17 frontend のみ usage_events を読む)。

### 担当タスクとレイヤー

| ID | 内容 | 主な触れ先 |
|----|------|-----------|
| T-14 | 構造化ログに `request_id` / `job_id` を相関 ID として伝播 | `internal/observability/logger/`, 新規 `internal/middleware/log/` |
| T-15 | Prometheus メトリクスを `/metrics` に公開 | `internal/observability/metrics/` (現状 `.gitkeep` のみ) |
| T-16a | LLM / render / ASR 呼び出しで `usage_events` 書き込み | LLM 呼び出し点 / レンダリング点 / ASR 呼び出し点 |
| T-16b | 認証 / 重要 CRUD / 署名 URL 発行で `audit_logs` 書き込み | 認証 middleware / handler 各種 |
| T-17 | Billing UI を FIXME から実装に置換 | `frontend/src/features/billing/` + 集計 API |

---

## 1. 現状

### 1.1 既存実装

`backend/internal/observability/logger/logger.go` の現状:

```go
return slog.New(handler).With("service", service)
```

ログには `service` フィールドしか付かない。`request_id` / `job_id` / `user_id` / `duration_ms` は未付与。

`backend/internal/observability/metrics/` は `.gitkeep` のみで Prometheus 未実装。`/metrics` エンドポイントなし。

### 1.2 DB スキーマ (作成済み)

#### usage_events
| カラム | 値 |
|--------|-----|
| `type` | ENUM `usage_type` = `llm_tokens` / `render_seconds` / `storage_bytes` / `egress_bytes` |
| `amount` | bigint (CHECK >= 0) |
| `platform` | ENUM `platform` = `web` / `api` / `worker` |
| `meta` | jsonb (デフォルト `{}`) |
| RLS | INSERT/SELECT 共に `user_id = auth.uid()` のみ。worker は service role で INSERT |

#### audit_logs
| カラム | 値 |
|--------|-----|
| `actor` | ENUM `actor_type` = `user` / `system` / `worker` |
| `action` | text (自由形式) |
| `entity_table` / `entity_id` | text + uuid |
| `diff` | jsonb |
| `ip_address` | inet (nullable) |
| `user_agent` | text (nullable) |
| `request_id` | uuid (nullable) ← **T-14 と直接連動するカラム** |
| RLS | ユーザは INSERT のみ可能、SELECT は service role |

### 1.3 重要な発見

#### 発見 1: `usage_type` に `asr_seconds` が存在しない

5_final.md M2 完了条件は「usage_events: 3 種類以上のイベントタイプ (**llm / render / asr**) が書き込まれる」と書かれているが、現行 ENUM には ASR 用の値がない。

**この扱いは §6.4 で決定が必要 (要設計判断)**。

#### 発見 2: `audit_logs.request_id` カラムが先取りで定義されている

migration 00010 の時点で `request_id uuid NULL` カラムが存在する。T-14 で middleware が生成する `request_id` をそのまま入れられるため、追加 migration は不要。

#### 発見 3: middleware ディレクトリが存在しない

`backend/internal/middleware/` がまだ無い。T-14 では新規ディレクトリ作成から始める。

---

## 2. T-14: 構造化ログ相関 ID 統合

### 2.1 ゴール

すべての INFO 以上の Go ログに **`request_id` (HTTP 起点) または `job_id` (worker 起点) のいずれか** が含まれる状態にする。HTTP middleware → handler / usecase / repo まで context.Context 経由でロガーを引き継ぐ。

### 2.2 標準フィールド (00-overview §3.2 準拠)

| キー | 型 | 起点 | 必須性 |
|------|-----|------|--------|
| `service` | string | logger.New | always |
| `request_id` | string (UUIDv4) | HTTP middleware | HTTP 起点なら必須 |
| `job_id` | string | worker dispatcher | worker 起点なら必須 |
| `user_id` | string | auth middleware | 認証通過後は必須 |
| `duration_ms` | int64 | handler 終了時 | HTTP 終了ログで必須 |
| `error_code` | string | error 発生時 | error 時は必須 |

### 2.3 実装方針

#### 2.3.1 context-aware ロガーパターン

```go
// internal/observability/logger/context.go (新規)
package logger

import (
    "context"
    "log/slog"
)

type ctxKey struct{}

func WithLogger(ctx context.Context, l *slog.Logger) context.Context {
    return context.WithValue(ctx, ctxKey{}, l)
}

func FromContext(ctx context.Context) *slog.Logger {
    if l, ok := ctx.Value(ctxKey{}).(*slog.Logger); ok {
        return l
    }
    return slog.Default()
}
```

context.Context 経由でロガーを取り回す。`.claude/rules/backend.md` の「context.Context を struct に保持しない」「第 1 引数で受け渡し」と整合。

#### 2.3.2 HTTP middleware (request_id 生成)

```go
// internal/middleware/log/request_id.go (新規ディレクトリ)
package log

import (
    "net/http"

    "github.com/google/uuid"
    "github.com/t4ko0522/vodai/backend/internal/observability/logger"
)

const headerRequestID = "X-Request-ID"

func RequestID(base *slog.Logger) func(http.Handler) http.Handler {
    return func(next http.Handler) http.Handler {
        return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
            reqID := r.Header.Get(headerRequestID)
            if reqID == "" {
                reqID = uuid.NewString()
            }
            w.Header().Set(headerRequestID, reqID)

            l := base.With("request_id", reqID)
            ctx := logger.WithLogger(r.Context(), l)
            next.ServeHTTP(w, r.WithContext(ctx))
        })
    }
}
```

- リクエストヘッダの `X-Request-ID` を尊重 (上位プロキシが付ける場合)
- 無ければ UUIDv4 を発番
- レスポンスヘッダにも `X-Request-ID` をエコー (デバッグ用)

#### 2.3.3 アクセスログ + duration_ms

```go
// internal/middleware/log/access.go (新規)
func Access(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        start := time.Now()
        sw := &statusWriter{ResponseWriter: w, status: 200}
        next.ServeHTTP(sw, r)

        logger.FromContext(r.Context()).Info("http",
            "method", r.Method,
            "path", r.URL.Path,
            "status", sw.status,
            "duration_ms", time.Since(start).Milliseconds(),
        )
    })
}
```

#### 2.3.4 認証 middleware で user_id 付与

```go
// 既存の auth middleware を拡張
if user != nil {
    l := logger.FromContext(ctx).With("user_id", user.ID)
    ctx = logger.WithLogger(ctx, l)
}
```

#### 2.3.5 worker dispatcher で job_id 付与

```go
// internal/usecase/jobs/dispatcher.go (M1 T-05b 抽出後の位置)
func (d *Dispatcher) handleJob(ctx context.Context, job *Job) {
    l := logger.FromContext(ctx).With("job_id", job.ID)
    ctx = logger.WithLogger(ctx, l)
    // 以降の処理は logger.FromContext(ctx) で job_id 付きのロガーが取れる
}
```

### 2.4 既存コードへの影響範囲

- 既存ハンドラ (`chat_handler.go` 等) の `slog.Info(...)` 直接呼び出しを **`logger.FromContext(ctx).Info(...)`** に置換
- 影響範囲は大きいので **一括変換 + grep でカバレッジ確認** が必要
- M1 で T-05a (chat executor 抽出) が終わっていれば対象が usecase レイヤーに集約されているため、grep の範囲は狭まる

### 2.5 テスト方針

- middleware 単体テスト: request_id がレスポンスヘッダにエコーされる / X-Request-ID 入力が尊重される / context にロガーが入る
- end-to-end: テスト用 handler でログを capture (`slog.NewTextHandler(&buf, ...)`) し、出力に `request_id` が含まれることを assert

### 2.6 完了条件 (T-14)

- [ ] `internal/observability/logger/context.go` で context-aware logger が動く
- [ ] `internal/middleware/log/request_id.go` / `access.go` が `server.go` の `http.Handler` チェインに組み込まれる
- [ ] worker dispatcher (M1 T-05b 後) で `job_id` 付きのロガーが context に入る
- [ ] 認証成功後のログに `user_id` が含まれる
- [ ] grep で `slog.Info/Warn/Error\(` の直接呼び出しが残らない (`logger.FromContext(ctx)` 経由のみ)
- [ ] middleware 単体テスト 3 件以上 green (request_id / access / user_id 伝播)

---

## 3. T-15: Prometheus メトリクス

### 3.1 ゴール

`/metrics` で 5 種類以上のメトリクスが公開され、命名が `vodai_<subsystem>_<name>_<unit>` 規約に揃う。

### 3.2 採用メトリクス (最低 5 種類)

| メトリクス名 | 種類 | ラベル | 取得点 |
|--------------|------|--------|---------|
| `vodai_http_request_duration_seconds` | Histogram | `method`, `path`, `status` | アクセスログ middleware と統合 |
| `vodai_http_requests_total` | Counter | `method`, `path`, `status` | 同上 |
| `vodai_queue_depth` | Gauge | `queue_name` (`chat` / `codegen` / `analyze`) | dispatcher が定期更新 |
| `vodai_llm_request_duration_seconds` | Histogram | `provider` (`gemini`), `purpose` (`chat_understanding` / `codegen` / `preference_extraction`) | LLM client wrapper |
| `vodai_render_duration_seconds` | Histogram | `format` (`mp4` 等) | レンダー usecase 終了時 |
| `vodai_auth_failures_total` | Counter | `reason` (`invalid_token` / `expired` / `rate_limit`) | 認証 middleware |

### 3.3 ラベル基数 (cardinality) 対策

- **`user_id` / `job_id` をラベルにしない** (基数爆発)
- `path` も raw URL を入れず、ルートテンプレート (`/api/v1/projects/:id`) に正規化
- ジョブ単位レイテンシ (`job_id` ラベル) は M3 T-24 で扱う

### 3.4 パッケージ配置

```
backend/internal/observability/metrics/
├── metrics.go                    : Prometheus collector 定義 + Registry
├── http.go                       : http middleware (Histogram 記録)
├── llm.go                        : LLM 呼び出しラッパー (Histogram 記録)
├── queue.go                      : Queue depth gauge updater
└── metrics_test.go
```

### 3.5 /metrics の公開境界 (要設計判断、§7.1 参照)

3 案併記。M2 着手時に決定:

| 案 | 設定 | デフォルト | リスク |
|----|------|-----------|--------|
| **A. SERVICE_TOKEN 認証 (推奨)** | `Authorization: Bearer <SERVICE_TOKEN>` を要求 | env で `METRICS_TOKEN` 設定 | トークン漏洩時に内部メトリクス漏れる |
| B. 内部ネットワーク限定 | Docker network 内のみ listen (別ポート 9090) | 9090 を expose しない | フロントから直接見えない (Prometheus サーバが取得) |
| C. リバプロ経由 + 認証 | 本番では Nginx / Caddy で認証 | 開発時は無認証 | 開発/本番で挙動が違う |

**推奨案 A**: M2 では SERVICE_TOKEN 認証で導入し、本番 Prometheus が値を pull する形にする。

### 3.6 認証失敗ログとの連動 (implementation-order.md Phase 5 残課題)

T-15 のメトリクス `vodai_auth_failures_total` を 既存の認証失敗 WARN ログとセットで増分する。

```go
// auth middleware (擬似)
if err != nil {
    metrics.AuthFailures.WithLabelValues(reason).Inc()
    logger.FromContext(ctx).Warn("auth failed", "reason", reason)
    http.Error(w, ..., http.StatusUnauthorized)
    return
}
```

### 3.7 完了条件 (T-15)

- [ ] `/metrics` で 6 種類のメトリクスが取れる
- [ ] 命名が `vodai_<subsystem>_<name>_<unit>` に揃っている
- [ ] `/metrics` が SERVICE_TOKEN なしで 401 (推奨案 A の場合)
- [ ] `vodai_auth_failures_total` が認証失敗 WARN ログと連動して増える (テスト 1 件)
- [ ] ラベルの基数チェック: path がルートテンプレートに正規化されている (テスト 1 件)
- [ ] `go test ./internal/observability/metrics/...` green

---

## 4. T-16a: usage_events 書き込み

### 4.1 ゴール

LLM 呼び出し / レンダー実行 / ASR 実行で `usage_events` に書き込みが発生する。書き込み失敗でユーザ操作が阻害されない (best-effort)。

### 4.2 書き込み点

#### 4.2.1 LLM 呼び出し (`type = 'llm_tokens'`, `amount = total_tokens`)

- `internal/infra/llm/` の Gemini client wrapper が記録
- `meta` に `model`, `purpose` (`chat_understanding` / `codegen` / `preference_extraction`), `input_tokens`, `output_tokens` を入れる
- `platform = 'worker'` (Go worker 経由) / `'api'` (HTTP handler 直接呼び出し)

#### 4.2.2 レンダー実行 (`type = 'render_seconds'`, `amount = duration_seconds`)

- `internal/usecase/jobs/render.go` (M1 T-05b 抽出後)
- `meta` に `format`, `width`, `height`, `fps`, `output_size_bytes` を入れる
- `platform = 'worker'`

#### 4.2.3 ASR 実行 (要設計判断あり)

5_final.md は ASR を type に含めると書いているが、`usage_type` ENUM に `asr_seconds` がない。**§6.4 で 3 案併記**:

| 案 | 内容 | 影響 |
|----|------|------|
| **A. `llm_tokens` に統合 (推奨)** | Voxtral は LLM ベースの音声モデルなので妥当。`meta.subtype = 'asr'` で区別 | ENUM 変更不要 / 統計集計で `meta` フィルタが必要 |
| B. 新規 migration で ENUM に追加 | `ALTER TYPE usage_type ADD VALUE 'asr_seconds';` | T-37 (migration rollback) の rollback が型変更で複雑化 |
| C. ASR は M2 では書き込まず M3 T-23 で扱う | M2 完了条件「3 種類以上 (llm / render / asr)」を「2 種類以上 (llm / render)」に緩める | 5_final.md 完了条件の更新が必要 |

### 4.3 best-effort 書き込みパターン

```go
// internal/usecase/metering/usage_writer.go (新規)
type UsageWriter struct {
    repo  UsageEventRepository
    queue chan *UsageEvent
}

func (w *UsageWriter) Record(ctx context.Context, ev *UsageEvent) {
    select {
    case w.queue <- ev:
    default:
        // queue full → ログだけ残して捨てる
        logger.FromContext(ctx).Warn("usage_events queue full, dropped", "type", ev.Type)
    }
}

// バックグラウンドで非同期書き込み
func (w *UsageWriter) start(ctx context.Context) {
    go func() {
        for ev := range w.queue {
            if err := w.repo.Insert(ctx, ev); err != nil {
                logger.FromContext(ctx).Warn("usage_events insert failed", "err", err, "type", ev.Type)
            }
        }
    }()
}
```

- バッファ付きチャネルで非同期化
- 書き込み失敗はログのみ (例外を返さない)
- queue 溢れ時は WARN ログ + ドロップ (本筋を阻害しない)

### 4.4 worker からの書き込み

Python worker は service role の Supabase client で直接 `usage_events.insert(...)` する。
ただし **本 M2 では Python 側書き込みは見送り**:
- T-16a は Go 経路 (LLM / render) のみ
- ASR は §4.2.3 の決定に依存
- Python 側 usage 書き込みは M3 T-23 (ASR 用途別自動選択) でまとめて扱う

### 4.5 完了条件 (T-16a)

- [ ] LLM 呼び出しで `usage_events.type = 'llm_tokens'` が記録される
- [ ] レンダー実行で `usage_events.type = 'render_seconds'` が記録される
- [ ] ASR の扱いが §4.2.3 推奨案に従って決定済み
- [ ] 書き込み失敗時に呼び出し元の処理が継続する (best-effort テスト 1 件)
- [ ] queue 溢れ時にドロップ + WARN ログ (テスト 1 件)
- [ ] 書き込み量計測テスト (一定時間内の書き込み件数チェック) 1 件

---

## 5. T-16b: audit_logs 書き込み

### 5.1 ゴール

認証成功失敗 / 重要 CRUD / 署名 URL 発行で `audit_logs` に書き込みが発生する。`audit_logs.request_id` に T-14 の request_id を入れて相関できる状態にする。

### 5.2 書き込み点

| イベント | actor | action | entity_table | diff の中身 |
|----------|-------|--------|--------------|-------------|
| サインイン成功 | `user` | `auth.signin` | `auth.users` | `{ "method": "password" / "oauth_github" 等 }` |
| サインイン失敗 | `system` | `auth.signin_failed` | `auth.users` | `{ "reason": "invalid_credentials" / "expired" }` |
| サインアウト | `user` | `auth.signout` | `auth.users` | `{}` |
| パスワードリセット要求 | `user` | `auth.password_reset_requested` | `auth.users` | `{ "email_hash": ... }` |
| プロジェクト作成 | `user` | `project.create` | `projects` | 作成内容の snapshot |
| プロジェクト更新 | `user` | `project.update` | `projects` | before/after diff |
| プロジェクト削除 | `user` | `project.delete` | `projects` | 削除直前の snapshot |
| 署名 URL 発行 | `user` / `worker` | `storage.signed_url_issued` | `assets` | `{ "ttl_seconds": ..., "operation": "upload" / "download" }` |
| 嗜好削除 | `user` | `preference.delete` | `preference_profiles` | 削除直前の snapshot |

### 5.3 実装パターン

T-16a と同じ best-effort writer を流用 (`internal/usecase/metering/audit_writer.go`):

```go
type AuditWriter struct {
    repo  AuditLogRepository
    queue chan *AuditLog
}

func (w *AuditWriter) Record(ctx context.Context, log *AuditLog) {
    // request_id を context から自動取得
    if log.RequestID == "" {
        log.RequestID = requestIDFromContext(ctx)
    }
    if log.UserAgent == "" {
        log.UserAgent = userAgentFromContext(ctx)
    }
    select {
    case w.queue <- log:
    default:
        logger.FromContext(ctx).Warn("audit_logs queue full, dropped")
    }
}
```

`request_id` と `user_agent` は middleware で context に詰めたものを自動で参照。

### 5.4 取り扱いの注意

- **`audit_logs` は RLS で SELECT 不可** (service role のみ)。M2 で「監査用 UI」を作る必要はない
- ユーザの個人情報を `diff` に入れる場合は **email 等を hash 化** すること
- パスワードや token 自体は **絶対に書き込まない**

### 5.5 完了条件 (T-16b)

- [ ] 認証成功 / 失敗 / サインアウトで書き込まれる
- [ ] プロジェクト CRUD (create / update / delete) で書き込まれる
- [ ] 署名 URL 発行で書き込まれる
- [ ] 嗜好削除 (T-09 / T-11 連動) で書き込まれる
- [ ] `audit_logs.request_id` に T-14 の request_id が入る (テスト 1 件)
- [ ] best-effort: 書き込み失敗で本処理が継続する (テスト 1 件)
- [ ] パスワード / token が `diff` に含まれていない (静的チェック or grep)

---

## 6. T-17: Billing UI 本実装

### 6.1 ゴール

`frontend/src/features/billing/BillingContent.tsx` の FIXME (「これは開発用のとりあえずのui」) を、`usage_events` 集計結果ベースの UI に置換する。

### 6.2 現状

```tsx
// frontend/src/features/billing/BillingContent.tsx (現状)
{/* FIXME: これは開発用のとりあえずのui。必ず修正すること。 */}
<p>これは開発用のとりあえずのui。必ず修正すること。</p>
```

### 6.3 必要な API

`/api/v1/usage/summary` のような集計エンドポイントが必要。**現状未実装**なので T-17 で追加する:

| Method | Path | 用途 |
|--------|------|------|
| `GET` | `/api/v1/usage/summary` | 直近 N 日 (デフォルト 30 日) の type 別 amount 合計 |
| `GET` | `/api/v1/usage/timeline` | 日次の type 別 amount (チャート用) |

**Next.js Backend は CRUD のみ** (.claude/rules/nextjs_backend.md) なので、集計クエリはどちらに置くか:
- 案 A: Next.js で Supabase 直接集計 (RLS 経由、SQL は薄い)
- 案 B: Go 側に集計 endpoint を新設 (時系列ロジックは Go に置く)

→ **案 A 推奨**: usage_events の SELECT は単純な GROUP BY のみで状態遷移ロジックを含まない。RLS で user_id でフィルタ済み。

### 6.4 UI 仕様

- 現在のプラン (既存表示) はそのまま
- 直近 30 日間の type 別 amount を Card で表示
  - `llm_tokens`: K tokens
  - `render_seconds`: 分: 秒
  - `storage_bytes`: MB / GB
  - `egress_bytes`: MB / GB
- 日次推移をシンプルな折れ線 (recharts 等) で表示 (オプション)
- プラン上限との比較 (プラン設計があれば)

### 6.5 完了条件 (T-17)

- [ ] BillingContent.tsx の FIXME が消える
- [ ] `/api/v1/usage/summary` が動作 (Vitest route テスト 2 件)
- [ ] 過去 30 日の type 別集計が表示される
- [ ] 値が 0 件のときも壊れない (空状態テスト 1 件)
- [ ] PlanComparison は既存のまま (M2 ではプラン設計に手を入れない)

---

## 7. 残る要設計判断

### 7.1 `/metrics` 公開境界 (§3.5)

3 案併記。**推奨案 A (SERVICE_TOKEN)** を採用予定。T-15 着手時に最終確認。

### 7.2 ASR の usage_events 表現 (§4.2.3 / 1.3 発見 1)

3 案併記。**推奨案 A (`llm_tokens` に統合)** を採用予定。
- 採用すると 5_final.md M2 完了条件「llm / render / asr」の文言を更新する必要 (T-20 で同期)
- 採用しない場合は migration 追加 → T-37 影響

### 7.3 Billing 集計 API の置き場所 (§6.3)

2 案併記。**推奨案 A (Next.js Backend で Supabase 直接集計)**。

### 7.4 既存ログ呼び出しの一括書き換え範囲

T-14 で `slog.Info(...)` 直接呼び出しを `logger.FromContext(ctx).Info(...)` に置換するが:
- M1 (T-05b H-R3 残り抽出) 完了**後**に T-14 を着手することで、書き換え対象が usecase レイヤーに集約されている状態でできる
- M1 完了前に着手すると `cmd/worker/main.go` も書き換え対象になり、手戻りが発生
- → **M1 T-05b 完了後に T-14 着手** を厳守

---

## 8. 着手順序 (ストリーム B 内)

```
T-14 (相関 ID 統合) ← M1 T-05b 完了後
   ├─ T-15 (Prometheus) ← T-14 完成後 (auth_failures が連動)
   ├─ T-16a (usage_events)
   │     └─ T-17 (Billing UI) ← T-16a 完成後
   └─ T-16b (audit_logs) ← T-14 完成後 (request_id を使う)
```

### 8.1 推奨着手順

1. **T-14** (相関 ID) ← 最優先。後段が全部依存
2. **T-15** (Prometheus) と **T-16a** (usage_events) と **T-16b** (audit_logs) を**並列着手** (3 並列)
3. **T-17** (Billing UI) ← T-16a 完成後

T-14 が ストリーム B の入口。T-14 完了までは T-15 / T-16a / T-16b が中途半端な状態になる (request_id なしで実装する意味が薄い)。

---

## 9. M2 内 観測性 完了条件 (チェックリスト)

00-overview.md §5.2 と同じ:

- [ ] すべての INFO 以上 Go ログに `request_id` または `job_id` が含まれる (e2e で抽出確認)
- [ ] `/metrics` で 5 種類以上のメトリクスが公開され、命名が `vodai_<subsystem>_<name>` 規約に揃っている
- [ ] `usage_events` に LLM / render / (§4.2.3 決定に応じて) ASR が記録される
- [ ] `audit_logs` に 認証 / プロジェクト CRUD / 署名 URL 発行 が記録される
- [ ] `audit_logs.request_id` に T-14 の request_id が伝播 (テスト 1 件)
- [ ] BillingContent.tsx の FIXME が消え、過去 30 日分の集計が表示される
- [ ] 認証失敗 WARN ログとメトリクスカウンタが連動 (implementation-order.md Phase 5 残課題解消)

---

## 10. リスク

| リスク | 対策 |
|--------|------|
| T-14 で既存ハンドラの書き換えが広範囲 | M1 T-05b 完了後に着手することで書き換え対象を絞る |
| Prometheus ラベル基数爆発 | path 正規化 / `user_id`/`job_id` をラベルにしない (§3.3) |
| usage_events 書き込みでアプリのレイテンシが悪化 | best-effort + 非同期キュー (§4.3) で本処理を阻害しない |
| audit_logs にセンシティブ情報が漏れる | `diff` 書き込み箇所のレビュー必須。パスワード / token は grep で禁止 |
| `/metrics` がインターネット公開されメトリクス漏洩 | SERVICE_TOKEN 認証 (推奨案 A) を導入。env 未設定時は `/metrics` を 503 で返す |
| ASR の type 表現が決まらず実装止まる | §4.2.3 の推奨案 A (`llm_tokens` 統合) で先に進め、M3 で再検討可能にする |

---

## 11. 改訂履歴

- 2026-05-14: 初版作成
