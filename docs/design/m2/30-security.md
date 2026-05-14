# 30. セキュリティ + 品質 — Redis レート制限 / Go 入力検証 / Go API テスト

**上位**: [00-overview.md](00-overview.md)
**対象タスク**: T-18 / T-33 / T-34
**スコープ**: M2 ストリーム C 前半。T-26 (2 段階サインアップ E2E + ボット対策) / T-27 (セッション失効 UX) は M3。

---

## 0. このドキュメントが扱う範囲

3 タスクとも **Go backend を中心としたセキュリティ穴埋め** が主旨。フロントエンドは T-18 でレート制限の呼び出し先が変わる程度の影響。

| ID | 内容 | 主な触れ先 |
|----|------|-----------|
| T-18 | レート制限を Redis 化 (再起動でも消えず、マルチインスタンス対応) | 新規 `backend/internal/middleware/ratelimit/` + 既存 `frontend/src/app/api/v1/(lib)/rate-limit.ts` の置換 |
| T-33 | type 別 (`render` / `plan` / `codegen` / `analyze` / `chat_understanding`) の input スキーマ検証を Go で実施 | `internal/app/api/*_handler.go` または新規 `internal/domain/job/input_schema.go` |
| T-34 | T-33 で追加した検証 + 主要エンドポイントの正常系を覆う Go API テスト | `internal/app/api/*_test.go` を拡充 |

---

## 1. 現状

### 1.1 重要な発見: レート制限が Next.js にある (レイヤー責務違反)

**5_final.md T-18 担当レイヤー = backend** だが、現行実装は **Next.js Backend** にある:

```
frontend/src/app/api/v1/(lib)/rate-limit.ts                  ← インメモリ sliding-window
frontend/src/app/api/v1/auth/signin/route.ts                 ← checkAuthRateLimit を呼ぶ
frontend/src/app/api/v1/auth/signup/route.ts                 ← 同上
frontend/src/app/api/v1/auth/signup/complete/route.ts        ← 同上
frontend/src/app/api/v1/auth/verify/route.ts                 ← 同上
frontend/src/app/api/v1/auth/resend/route.ts                 ← 同上
frontend/src/app/api/v1/auth/password/forgot/route.ts        ← 同上
frontend/src/app/api/v1/auth/password/reset/route.ts         ← 同上
```

`.claude/rules/nextjs_backend.md` は明示的に「レート制限が必要なエンドポイントはここでは扱わない (Go 側で制御)」と書いており、現行実装は**ルール違反**。

しかし auth ルート群は **Next.js でしか実装されていない** (Go に auth handler は無く、Supabase Auth を Next.js から直接叩いている)。Go に auth ルートを移すのは M2 のスコープを超える。

### 1.2 重要な発見: Go backend にレート制限実装ゼロ

Grep で `RateLimit` / `429` / `Limiter` / `Throttle` のいずれにもヒットしない。
ジョブ系エンドポイント (`/chat/messages`, `/conversations`, `/jobs/{jobId}`) は **無防備**。

### 1.3 重要な発見: Go 入力検証が薄い

`backend/internal/app/api/chat_handler.go` 例:

```go
var req chatMessageRequest
if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
    writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
    return
}
```

- json 構造体タグでデコードしているが、**範囲 / 列挙 / 必須フィールドの検証なし**
- `userMessageMaxLen = 4000` のような定数チェックは個別 handler で散在
- type 別 (render / plan / codegen / analyze / chat_understanding) の input スキーマは未定義

### 1.4 既存のエラーコード規約

`backend/internal/domain/job/error_code.go`:

```go
const (
    ErrorPrefixTransient = "ERR_TRANSIENT_"
    ErrorPrefixPermanent = "ERR_PERMANENT_"
    ErrorPrefixResource  = "ERR_RESOURCE_"
)
```

T-33 / T-18 の新規エラーコードはこの規約に沿わせる (00-overview §3.1 と整合)。

---

## 2. T-18: レート制限 Redis 化

### 2.1 ゴール

- 再起動でリミットが消えない
- マルチインスタンス時にレートが穴あきにならない (共有ストア)
- Go backend のジョブ系エンドポイントに新規に適用
- Next.js Backend の auth ルートは Redis-backed の実装に置換 (frontend 側 share)

### 2.2 設計の核

**「Redis を共有ストアとして Go と Next.js の両方から同一スキームで触る」** 案を採用する。Go 側に「実装本体」を置き、Next.js は同じ Redis に同じキー形式で書く薄いクライアントだけを持つ。

#### 採用しない案

- Go-only middleware で完結させ、Next.js auth ルートからレート制限を外す
  → auth ルートが無防備になり危険 (M2 で取れない)
- Next.js から Go の `/internal/v1/ratelimit/check` を REST 呼び出し
  → ホップが増えてレイテンシ悪化。auth ルートの目的 (高速判定) と矛盾
- Next.js は自前の Redis library で完結、Go は別実装
  → 同じレートを 2 つ実装する重複 (バグの温床)

### 2.3 Redis スクリプト (Lua) で sliding window

```lua
-- ratelimit.lua
-- KEYS[1]: window key (e.g. "rl:auth:1.2.3.4")
-- ARGV[1]: now (epoch ms)
-- ARGV[2]: window_ms
-- ARGV[3]: limit
-- 戻り値: {allowed, remaining, retry_after_ms}

local key = KEYS[1]
local now = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local cutoff = now - window_ms

-- 古いタイムスタンプを削除
redis.call("ZREMRANGEBYSCORE", key, "-inf", cutoff)
local count = redis.call("ZCARD", key)

if count >= limit then
    local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
    local retry_after = oldest[2] + window_ms - now
    return {0, 0, retry_after}
end

redis.call("ZADD", key, now, now)
redis.call("PEXPIRE", key, window_ms)
return {1, limit - count - 1, 0}
```

- ZSET でタイムスタンプを格納
- Lua スクリプトでアトミックに count + add
- PEXPIRE で TTL を window 幅に設定 (自動的に古いキーが消える)

### 2.4 パッケージ配置 (Go)

```
backend/internal/middleware/ratelimit/
├── ratelimit.go              : Limiter 構造体 + Allow メソッド
├── lua.go                    : 上記 Lua スクリプトの埋め込み
├── http.go                   : http.Handler 用 middleware
└── ratelimit_test.go
```

```go
// internal/middleware/ratelimit/ratelimit.go
package ratelimit

import (
    "context"
    "time"

    "github.com/redis/go-redis/v9"
)

type Result struct {
    Allowed       bool
    Remaining     int
    RetryAfter    time.Duration
}

type Limiter struct {
    rdb        *redis.Client
    keyPrefix  string
    window     time.Duration
    limit      int
}

func New(rdb *redis.Client, keyPrefix string, window time.Duration, limit int) *Limiter { /* ... */ }

func (l *Limiter) Allow(ctx context.Context, key string) (*Result, error) { /* Lua eval */ }
```

### 2.5 設定 (M2 着手時に最終確定、§6.3)

| エンドポイント群 | キー軸 | window | limit | 適用方法 |
|----------------|---------|--------|-------|---------|
| **auth: signin / signup / resend / verify / password.*** | IP | 60s | 10 | Next.js (Redis 直接) |
| **chat: POST /chat/messages** | user_id | 60s | 30 | Go middleware |
| **codegen: GET /jobs/{jobId}/codegen** | user_id | 60s | 60 | Go middleware (polling 用に高め) |
| **render: POST /render** | user_id | 600s | 20 | Go middleware |
| **export 系** | user_id | 600s | 10 | Go middleware |

### 2.6 Next.js 側の置換

```ts
// frontend/src/app/api/v1/(lib)/rate-limit.ts (置換)
import { Redis } from "ioredis"

const redis = new Redis(process.env.REDIS_URL!)
const luaScript = `...` // §2.3 と同じ

export async function checkRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const result = await redis.eval(luaScript, 1, key, Date.now().toString(), windowMs.toString(), limit.toString()) as [number, number, number]
  return {
    success: result[0] === 1,
    remaining: result[1],
    resetMs: result[2],
  }
}

export function checkAuthRateLimit(ip: string): Promise<RateLimitResult> {
  return checkRateLimit(`rl:auth:${ip}`, 10, 60_000)
}
```

- **インメモリ Map を削除**
- **既存の `checkAuthRateLimit` の呼び出し側は無変更**
- 既存呼び出しテストの fixture を Redis モック (`ioredis-mock`) に差し替え

### 2.7 エラーコード (00-overview §3.1 反映)

新規:

```go
// internal/domain/job/error_code.go に追加
const (
    // Resource — レート制限超過
    RateLimitExceededErrorCode = "ERR_RESOURCE_RATE_LIMIT_EXCEEDED"
)
```

HTTP ステータスは `429 Too Many Requests`、レスポンスボディに `Retry-After` ヘッダ + `error_code` を含める。

### 2.8 完了条件 (T-18)

- [ ] `internal/middleware/ratelimit/` の Lua スクリプトが Redis で動く (integration test 1 件)
- [ ] Go middleware が chat / codegen / render / export エンドポイントに適用
- [ ] Next.js 側のインメモリ実装が削除され、Redis-backed 実装に置換
- [ ] 既存 auth ルート 7 件のテストが green (`ioredis-mock` などのモックを使用)
- [ ] 統合テスト: 2 つの Go プロセスから同一 user_id でリクエストを送ると合計でレートが守られる (mock or testcontainers)
- [ ] レスポンス: 429 + `Retry-After` + `error_code = ERR_RESOURCE_RATE_LIMIT_EXCEEDED`
- [ ] auth ルートの IP 取得が proxy 経由 (`X-Forwarded-For`) に対応

---

## 3. T-33: Go type 別 input スキーマ検証

### 3.1 ゴール

`render` / `plan` / `codegen` / `analyze` / `chat_understanding` の 5 type について、必須フィールド / 範囲 / 列挙値 / サイズ上限 を Go ハンドラ層で検証する。フロント Zod に依存しない多重防御を実現する。

### 3.2 5 type の入力スキーマ (案)

実装着手時に最終決定。M2 では下記をベースに `type` 別の schema を Go で定義する。

#### render
```yaml
type: render
required: [project_id, composition_id, format, output_url]
fields:
  project_id: uuid
  composition_id: string (1-128)
  format: enum [mp4, webm]
  fps: int [24, 30, 60]
  width: int [320, 7680]
  height: int [240, 4320]
  duration_seconds: float (0, 1800]
  output_url: minio_url
```

#### plan
```yaml
type: plan
required: [project_id, intent]
fields:
  project_id: uuid
  intent: string (1-2000)
  context_refs: array of uuid (max 100)
```

#### codegen
```yaml
type: codegen
required: [project_id, intent, base_code]
fields:
  project_id: uuid
  intent: string (1-2000)
  base_code: string (max 100_000)
  context_refs: array (max 100)
```

#### analyze
```yaml
type: analyze
required: [project_id, asset_id, kinds]
fields:
  project_id: uuid
  asset_id: uuid
  kinds: array enum [asr, emotion, scene] (min 1, max 3)
```

#### chat_understanding
```yaml
type: chat_understanding
required: [user_id, project_id, user_message]
fields:
  user_id: uuid
  project_id: uuid
  conversation_id: uuid (optional, MVP: server-generated if missing)
  user_message: string (1-4000)   # 既存 userMessageMaxLen と整合
  workspace: jsonb (max 64KB)
```

### 3.3 実装パターン

```go
// internal/domain/job/input_schema.go (新規)
package job

import "errors"

type InputType string

const (
    InputTypeRender            InputType = "render"
    InputTypePlan              InputType = "plan"
    InputTypeCodegen           InputType = "codegen"
    InputTypeAnalyze           InputType = "analyze"
    InputTypeChatUnderstanding InputType = "chat_understanding"
)

type Validator interface {
    Validate() error
}

// Each handler defines its request struct + Validate method.
type ChatMessageRequest struct { /* ... */ }

func (r *ChatMessageRequest) Validate() error {
    if r.UserMessage == "" || len(r.UserMessage) > userMessageMaxLen {
        return ErrInvalidUserMessage // returns ERR_PERMANENT_CHAT_INPUT
    }
    if _, err := uuid.Parse(r.ProjectID); err != nil {
        return ErrInvalidProjectID
    }
    // ...
    return nil
}
```

handler は:

```go
var req ChatMessageRequest
if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
    writeError(w, http.StatusBadRequest, "ERR_PERMANENT_INVALID_JSON", err)
    return
}
if err := req.Validate(); err != nil {
    writeError(w, http.StatusBadRequest, errorCodeFor(err), err)
    return
}
```

### 3.4 新規エラーコード (00-overview §3.1 整合)

```go
const (
    // Permanent — 入力検証失敗
    InvalidJSONErrorCode             = "ERR_PERMANENT_INVALID_JSON"
    InvalidInputRenderErrorCode      = "ERR_PERMANENT_INPUT_RENDER"
    InvalidInputPlanErrorCode        = "ERR_PERMANENT_INPUT_PLAN"
    InvalidInputCodegenErrorCode     = "ERR_PERMANENT_INPUT_CODEGEN"
    InvalidInputAnalyzeErrorCode     = "ERR_PERMANENT_INPUT_ANALYZE"
    // ChatInputErrorCode = "ERR_PERMANENT_CHAT_INPUT"  // 既存
)
```

### 3.5 完了条件 (T-33)

- [ ] 5 type の `Validate()` メソッドが定義され、必須 / 範囲 / 列挙が検証される
- [ ] 検証失敗時に HTTP 400 + `error_code = ERR_PERMANENT_INPUT_*` が返る
- [ ] 既存 handler の散在チェック (`userMessageMaxLen` 等) が Validator に集約される
- [ ] 単体テストで境界値ケースが各 type 最低 3 件 (空 / 範囲外 / 不正フォーマット)
- [ ] 既存テストが green

---

## 4. T-34: Go API テスト (入力検証 + 正常系)

### 4.1 ゴール

主要エンドポイント (render / plan / codegen / chat / conversations / preferences) について、**正常系 + T-33 で追加した検証境界値** をテストでカバー。CI (T-06) で実行される。

### 4.2 対象エンドポイントとテストカバレッジ目標

| ハンドラ | 正常系 | 認証なし (401) | 入力検証失敗 (400) | 認可違反 (403/404) | レート超過 (429) |
|---------|--------|---------------|-------------------|------------------|----------------|
| `POST /chat/messages` | 1 | 1 | 3 (空 / 長すぎ / UUID 不正) | 1 (他ユーザ project) | 1 |
| `GET /chat/messages/{id}/stream` | 1 | 1 | - | 1 | - |
| `GET /jobs/{jobId}/codegen` | 1 | 1 | - | 1 | 1 |
| `GET /conversations` | 1 | 1 | - | - | - |
| `POST /render` (M2 内対象なら) | 1 | 1 | 3 | 1 | 1 |
| `GET/POST/PATCH/DELETE /preferences` (T-09 完了後) | 4 | 1 | 2 | 1 | - |

### 4.3 テスト方針

#### モック / fake repo 戦略
- **DB 層**: `chatMessageRepository` 等の interface に対する fake (in-memory)
- **Redis**: `miniredis` または mock library
- **LLM**: interface 経由のスタブ (`stub.LLMClient`)
- **MinIO**: 既存パターン (interface + fake)

#### test helper
```go
// internal/app/api/testing.go (新規)
func newTestServer(t *testing.T, opts ...Option) *httptest.Server { /* ... */ }
func newAuthedRequest(t *testing.T, userID, method, path string, body io.Reader) *http.Request { /* ... */ }
func assertJSONError(t *testing.T, resp *http.Response, status int, code string) { /* ... */ }
```

#### flaky 対策 (.claude/rules/backend.md)
- `time.Sleep` 禁止
- 非同期処理は **channel での同期化** または **context.Done() 待機**
- SSE テスト (`chat_stream_handler_test.go` の既存パターン) を踏襲

### 4.4 完了条件 (T-34)

- [ ] 主要 6 ハンドラに正常系 1 件以上
- [ ] 認証なしリクエストが 401 を返す (各ハンドラ 1 件)
- [ ] T-33 で追加した境界値検証 (各 type 3 件以上) がテストされる
- [ ] 認可違反 (他ユーザ project) が 403 または 404 (どちらにするか §6.4 で決定)
- [ ] T-18 のレート制限が 429 を返す (主要エンドポイント 1 件)
- [ ] `go test ./internal/app/api/...` が CI (T-06) でパス
- [ ] `time.Sleep` 依存テストが新規に増えていない

---

## 5. 着手順序 (ストリーム C 内)

```
T-33 (input schema) ── T-34 (API test) ← T-33 の境界値ケースを使う
T-18 (rate limit Redis 化)              ← T-33 / T-34 とは独立
```

### 5.1 推奨着手順

1. **T-33** (Validate メソッド + エラーコード追加) ← まずここを固める
2. **T-18** (Redis レート制限) と **T-34** (API テスト) を**並列着手**
3. T-34 の中で T-18 のレート超過テストを含める

T-18 と T-33 はファイル衝突しない (`internal/middleware/ratelimit/` vs `internal/app/api/*_handler.go`)。並列可能。

---

## 6. 残る要設計判断

### 6.1 auth ルートを Go に移すかどうか (将来検討)

- 現状: auth は Next.js Backend で Supabase Auth 直接
- ルール (.claude/rules/nextjs_backend.md) では「レート制限は Go」だが、auth ルート自体が Next.js にある
- **M2 では現状維持** (Redis を共有することで実用上の問題は解消)
- M3 以降の T-26 / T-27 で auth フロー全体を見直す際に再検討

### 6.2 認可違反のステータスコード (403 vs 404)

- 403: 「アクセス禁止」が明示的に伝わる
- 404: 「リソースが存在するかどうか」を漏らさない (情報隠蔽)

**推奨: 404** (個人プロジェクトだがセキュリティ寄りに倒す)。RLS で SELECT 不可なら自然に 404 になる。

### 6.3 レート制限の具体値 (§2.5)

T-18 着手時に最終決定。本ドキュメントの数値は **デフォルト案**。

### 6.4 Redis client library の選択

- Go: 既存 `github.com/redis/go-redis/v9` (Pub/Sub で使用済み) → 流用
- Next.js: 既存利用なし。**`ioredis`** を新規追加 (Node.js で最も成熟)

### 6.5 IP 取得の信頼境界

`X-Forwarded-For` を信頼するかどうかは upstream proxy の設定に依存。
- M2 デプロイ前提なら **`X-Forwarded-For` の rightmost を採用** (最後の信頼できる proxy)
- 環境変数で `TRUST_PROXY_HOPS=N` を設定可能にする

---

## 7. M2 内 セキュリティ + 品質 完了条件 (チェックリスト)

00-overview.md §5.3 と同じ:

- [ ] レート制限が Redis 実装に置換され、再起動でリミットが消えない (統合テスト green)
- [ ] type ごとの input スキーマ検証が render / plan / codegen / analyze / chat_understanding の全てに存在
- [ ] 主要エンドポイント (render / plan / codegen / chat / conversations / preferences) に正常系 + 境界値テストが各 1 件以上
- [ ] T-34 が CI (T-06 = `go test ./...`) で実行される
- [ ] エラーコード規約 `ERR_PERMANENT_INPUT_*` / `ERR_RESOURCE_RATE_LIMIT_EXCEEDED` が `error_code.go` に集約

---

## 8. リスク

| リスク | 対策 |
|--------|------|
| Redis が落ちた時にレート制限が全機能停止 | **fail-open** (Redis エラー時はリクエストを通す) + WARN ログ + メトリクス。fail-closed にするとサービスダウン |
| Lua スクリプトのバグでアトミック性が壊れる | テストで「並行 1000 リクエストで limit ぴったり」を確認 |
| 既存 auth テストが Redis 依存になり flaky | `ioredis-mock` を使う / テスト用 Redis を testcontainers で起動 |
| T-33 で過剰検証になり既存リクエストが落ちる | 段階的ロールアウト: 最初は WARN ログのみ → 全件問題なければエラー化 |
| T-34 のテストが node_modules を含む grep で誤検知 | テスト範囲は `backend/` のみに限定、`/sandbox/node_modules/` を除外 |
| Next.js 側で `ioredis` 依存が増えてバンドルサイズ増 | server-only コードなので bundle に影響なし (`"server-only"` import を維持) |

---

## 9. 改訂履歴

- 2026-05-14: 初版作成
