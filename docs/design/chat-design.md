# チャット機能設計書（VODAI）

## 1. 概要・目的

### 1.1 目的

エディタ上のチャットUIからユーザーが自然言語で動画編集を指示し、AIが意図を理解してRemotionコードを生成・適用するパイプラインを構築する。

### 1.2 設計変更（product-design.md / backend-design.md からの差分）

| 項目 | 旧設計 | 新（本設計） |
|------|--------|--------------|
| 会話理解 | Python LLM（不特定） | **Gemma3**（セルフホスト） |
| コード生成 | Claude API | **CodeLlama**（セルフホスト） |
| 推論基盤 | 外部API | Ollama（開発）/ vLLM・TGI（本番） |
| API互換性 | 各社SDK | **OpenAI互換API統一** |
| チャットAPI提供元 | Next.js（暫定）→ Go（将来） | **初期から Go** |
| 認証方式（チャット） | Next.js で JWT → Go に SERVICE_TOKEN | **Go が直接 Supabase JWT 検証** |
| Go ↔ Worker 通信 | DB Queue（MVP）→ Redis（将来） | **初期から Redis**（`go-redis`） |
| ストレージSDK | 未定 | **`minio-go`**（Go から MinIO 直接操作） |

> `backend-design.md` 16章の plan/codegen 契約定義（入出力スキーマ）は変更しない。実行主体のモデルのみ差し替える。
> `backend-design.md` §5 では「MVP は DB Queue、Redis は将来」としていたが、本設計ではチャットの低レイテンシ要件のため **初期から Redis を採用** する。

### 1.3 Go 主導の設計根拠

チャット機能は単純な CRUD ではなく **パイプライン制御** が本質:

- **SSE ストリーミング**: Go の goroutine モデルは長時間 SSE 接続に適する
- **ジョブ制御との一貫性**: plan/codegen ジョブと同じ制御面で管理できる
- **状態遷移管理**: メッセージの pending → streaming → completed 遷移は Go の得意領域
- **Python Worker 統合**: Go → Python の通信パスが既に設計済み（`backend-design.md` §15）
- **Redis キュー**: Go ↔ Python 間を Redis（`go-redis`）で接続し、低レイテンシなタスク配信 + ストリーミング結果返却を実現
- **MinIO 直接操作**: 生成コードの保存を Go から `minio-go` で直接行い、Next.js を介さない
- **暫定アーキテクチャの排除**: 最初から本番構成で構築し、移行コストを回避

### 1.4 デュアルモデルの責務分担

```
ユーザー発話
    ↓
  Gemma3（会話理解）
    ├─ chat_reply → 通常の会話応答
    ├─ needs_clarification → 追加質問
    └─ code_request → 要件要約を生成
                        ↓
                  CodeLlama（コード生成）
                        ↓
                  バリデーション → code_artifacts 保存
```

- **Gemma3**: 会話理解、意図分類、要件構造化、嗜好メモリ参照。コードは生成しない
- **CodeLlama**: 構造化された要件からRemotionコードを生成。会話は行わない

### 1.5 既存資産の活用

| 既存資産 | 場所 | 活用方法 |
|----------|------|----------|
| チャットUI | `editor-chat.tsx` | そのまま使用。コードブロック表示・適用ボタンを拡張 |
| UI状態管理 | `use-editor-ui-state.ts` L70 TODO | LLM API呼び出しを接続 |
| 嗜好メモリ | `preference_profiles` テーブル | Gemma3プロンプトに注入 |
| plan/codegen契約 | `backend-design.md` 16章 | 入出力スキーマをそのまま採用 |
| Go API 設計 | `backend-design.md` §10-11 | 認証・設定管理パターンを踏襲 |

---

## 2. パイプラインアーキテクチャ

### 2.1 全体構成

```
┌─────────────────────────────────────────────────────────────────┐
│                     Frontend (Next.js)                          │
├─────────────────────────────────────────────────────────────────┤
│  EditorChat UI → use-chat.ts hook                              │
│    ↓ POST /chat/conversations/{cid}/messages (Bearer JWT)      │
│    ↓ SSE応答受信                                                │
└─────────────────────────────────────────────────────────────────┘
                              │ Supabase JWT
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Go API (Chat + Job Control)                 │
│                     SDK: go-redis, minio-go, pgx               │
├─────────────────────────────────────────────────────────────────┤
│  1. Supabase JWT 検証 → user_id 取得                           │
│  2. conversation 所有権検証                                     │
│  3. user message → DB 保存 (chat_messages)                     │
│  4. assistant message → DB 保存 (status: pending)              │
│  5. Redis LPUSH でチャットタスクを Python Worker に配信         │
│  6. Redis SUBSCRIBE で Worker からのストリーミング結果を受信    │
│  7. SSE ストリーミングを Frontend へ中継                        │
│  8. assistant message → status: completed に更新               │
│  9. code_request 時: minio-go で code_artifacts を MinIO に保存 │
│ 10. usage_events 記録（トークン使用量）                        │
└─────────────────────────────────────────────────────────────────┘
                │                              │
                │ Redis (go-redis)              │ MinIO (minio-go)
                ▼                              ▼
┌────────────────────────┐    ┌────────────────────────────────┐
│        Redis           │    │            MinIO               │
│  ・chat:tasks (List)   │    │  ・artifacts/{...}/files/      │
│  ・chat:stream:{id}    │    │  ・artifacts/{...}/manifest    │
│    (Pub/Sub channel)   │    │  ・renders/... (将来)          │
└────────────────────────┘    └────────────────────────────────┘
                │
                │ redis-py (BRPOP + PUBLISH)
                ▼
┌─────────────────────────────────────────────────────────────────┐
│                     Python Worker (Redis Consumer)              │
├─────────────────────────────────────────────────────────────────┤
│  BRPOP chat:tasks → タスク受信                                  │
│                                                                 │
│  Step 1: Gemma3 — 意図分類                                     │
│    入力: user_message + conversation_history + preferences      │
│    出力: response_type + content                                │
│    → PUBLISH chat:stream:{id} (ストリーミングチャンク)          │
│                                                                 │
│  Step 2 (code_request時): Gemma3 — 要件要約                    │
│    出力: structured requirements (backend-design.md 16.2準拠)   │
│                                                                 │
│  Step 3 (code_request時): CodeLlama — コード生成                │
│    出力: generated React/Remotion code                          │
│                                                                 │
│  Step 4 (code_request時): バリデーション                        │
│    禁止import/API検査 + 構文チェック                            │
│                                                                 │
│  → PUBLISH chat:stream:{id} で完了イベント送信                  │
└─────────────────────────────────────────────────────────────────┘
```

### 2.2 ルーティング構成

```
リバースプロキシ (nginx / Caddy)
    │
    ├─ /api/v1/*     → Next.js (既存 CRUD)
    ├─ /chat/*       → Go API  (チャット専用)
    └─ /jobs/*       → Go API  (ジョブ制御、既存設計)
```

フロントエンドは Go API のチャットエンドポイントに **直接リクエスト** する（Next.js を経由しない）。

### 2.3 Gemma3 応答分岐スキーマ

```jsonc
// Gemma3 出力（schema validate 必須）
{
  "response_type": "chat_reply" | "needs_clarification" | "code_request",
  "content": "応答テキスト（chat_reply / needs_clarification 時）",
  "requirements": {
    // code_request 時のみ。backend-design.md 16.2 の output.requirements 準拠
    "summary": "string",
    "changes": [
      {
        "target": "string",
        "property": "string",
        "action": "string",
        "value": "any | null",
        "constraint": "string | null"
      }
    ],
    "affected_components": ["string"],
    "preferences_applied": [
      { "id": "string", "key": "string", "value": "any" }
    ]
  }
}
```

### 2.4 CodeLlama 出力スキーマ

```jsonc
{
  "files": [
    {
      "path": "src/Composition.tsx",
      "content": "// generated code...",
      "action": "create" | "update" | "delete"
    }
  ],
  "explanation": "変更内容の説明"
}
```

---

## 3. LLMクライアント抽象化

### 3.1 方針

Ollama / vLLM / TGI はすべて **OpenAI互換API** を提供する。Python `openai` パッケージで統一し、エンドポイント・モデル名を環境変数で切り替える。

### 3.2 環境変数

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `CHAT_LLM_BASE_URL` | 任意 | `http://localhost:11434/v1` | Gemma3 エンドポイント |
| `CHAT_LLM_MODEL` | 任意 | `gemma3` | Gemma3 モデル名 |
| `CHAT_LLM_API_KEY` | 任意 | `ollama` | APIキー（Ollama は任意値） |
| `CODE_LLM_BASE_URL` | 任意 | `http://localhost:11434/v1` | CodeLlama エンドポイント |
| `CODE_LLM_MODEL` | 任意 | `codellama` | CodeLlama モデル名 |
| `CODE_LLM_API_KEY` | 任意 | `ollama` | APIキー |
| `LLM_TIMEOUT_SECONDS` | 任意 | `120` | リクエストタイムアウト |
| `LLM_MAX_RETRIES` | 任意 | `2` | LLM呼び出しリトライ上限 |

### 3.3 環境別設定

| 環境 | Gemma3 | CodeLlama | 備考 |
|------|--------|-----------|------|
| 開発 | Ollama `localhost:11434/v1` | Ollama `localhost:11434/v1` | ローカルGPU |
| 本番 | vLLM/TGI（リモートGPU） | vLLM/TGI（リモートGPU） | Vast.ai等 |

### 3.4 クライアント実装方針

```python
# worker/src/llm/client.py
# openai パッケージの AsyncOpenAI を使用
# base_url と model を環境変数で注入
# ストリーミング対応（stream=True）
# タイムアウト・リトライは openai パッケージの機能を利用
```

Worker ルール準拠:
- LLM結果は unknown として受け取り、必ず schema validate
- validate 失敗は自動リトライ（短い再プロンプト）、それでもダメなら failed として返す
- プロンプトは `prompts/` 配下に集約、変数注入のみ許可

---

## 4. データベーススキーマ

### 4.1 ENUM追加

```sql
CREATE TYPE chat_message_role AS ENUM ('user', 'assistant', 'system');
CREATE TYPE chat_message_status AS ENUM ('pending', 'streaming', 'completed', 'failed');
```

### 4.2 `conversations` テーブル

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid not null` → `projects(id) ON DELETE CASCADE`
* `title text not null default ''`
* `message_count int not null default 0`
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**constraints**

* `message_count >= 0`

**index**

* `(user_id)` — RLS用
* `(project_id, updated_at desc)` — プロジェクト内の会話一覧

**RLS**: `user_id = (SELECT auth.uid())` で SELECT/INSERT/UPDATE/DELETE

### 4.3 `chat_messages` テーブル

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `conversation_id uuid not null` → `conversations(id) ON DELETE CASCADE`
* `role chat_message_role not null`
* `content text not null`
* `status chat_message_status not null default 'completed'`
* `metadata jsonb not null default '{}'`
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**metadata の用途**

```jsonc
{
  // assistant メッセージの場合
  "response_type": "chat_reply" | "needs_clarification" | "code_request",
  "model": "gemma3",              // 使用モデル
  "code_artifact_id": "uuid",     // code_request 時の生成コードID
  "generation_time_ms": 1234,     // LLM応答時間
  "token_usage": {
    "input_tokens": 500,
    "output_tokens": 200
  }
}
```

**index**

* `(user_id)` — RLS用
* `(conversation_id, created_at asc)` — 会話内メッセージ順序
* `(conversation_id, created_at desc)` — 最新メッセージ取得

**RLS**: `user_id = (SELECT auth.uid())` で SELECT/INSERT/UPDATE/DELETE

> Go は **service role** で DB アクセスし、RLS を迂回する（`backend-design.md` §RLS例外に準拠）。
> RLS は Next.js からの直接アクセスや管理ツール用の安全装置として残す。

### 4.4 updated_at トリガー

既存の `update_updated_at_column()` を `conversations` と `chat_messages` に適用。

### 4.5 ER関係

```
profiles (1) ── conversations (N)
projects (1) ── conversations (N)
conversations (1) ── chat_messages (N)
```

既存の `database-design.md` コアERに追加。

---

## 5. Go API — チャットエンドポイント

### 5.1 Supabase JWT 検証

Go がフロントエンドからの JWT を直接検証する。`backend-design.md` §10.2 の認証フローを拡張。

```
外部（インターネット）
    │ HTTPS + Supabase JWT
    ▼
リバースプロキシ
    ├─ /api/v1/* → Next.js（既存 CRUD、JWT 検証は Next.js 側）
    ├─ /chat/*   → Go API（JWT 検証は Go 側）  ← 新規
    └─ /jobs/*   → Go API（SERVICE_TOKEN 検証、Next.js 経由）
```

#### JWT 検証方式

| 項目 | 値 |
|------|-----|
| アルゴリズム | HS256（Supabase デフォルト） |
| シークレット | `SUPABASE_JWT_SECRET`（環境変数） |
| 検証内容 | 署名、有効期限（exp）、発行者（iss） |
| user_id 取得 | JWT payload の `sub` フィールド |

```go
// ミドルウェア擬似コード
func JWTAuthMiddleware(jwtSecret string) func(http.Handler) http.Handler {
    return func(next http.Handler) http.Handler {
        return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
            token := extractBearerToken(r)
            claims, err := validateSupabaseJWT(token, jwtSecret)
            if err != nil {
                http.Error(w, `{"error":"unauthorized"}`, 401)
                return
            }
            ctx := context.WithValue(r.Context(), "user_id", claims.Subject)
            next.ServeHTTP(w, r.WithContext(ctx))
        })
    }
}
```

#### 追加環境変数

| 変数名 | 必須 | 説明 |
|--------|------|------|
| `SUPABASE_JWT_SECRET` | 必須 | Supabase プロジェクトの JWT シークレット |

### 5.2 エンドポイント一覧

| メソッド | パス | 用途 | 認証 |
|----------|------|------|------|
| `POST` | `/chat/conversations` | 会話作成 | JWT |
| `GET` | `/chat/conversations` | 会話一覧（ページング） | JWT |
| `GET` | `/chat/conversations/{id}` | 会話詳細 | JWT |
| `DELETE` | `/chat/conversations/{id}` | 会話削除 | JWT |
| `POST` | `/chat/conversations/{id}/messages` | メッセージ送信（SSE応答） | JWT |
| `GET` | `/chat/conversations/{id}/messages` | メッセージ履歴取得（ページング） | JWT |

### 5.3 会話作成

**Request**

```jsonc
POST /chat/conversations
{
  "project_id": "uuid",       // 必須
  "title": "字幕編集について"  // optional
}
```

**Response** (201)

```jsonc
{
  "id": "uuid",
  "project_id": "uuid",
  "title": "字幕編集について",
  "message_count": 0,
  "created_at": "ISO8601",
  "updated_at": "ISO8601"
}
```

**検証**:
- `project_id` が存在し、`user_id` が所有者であること
- `title` は最大200文字

### 5.4 会話一覧

**Request**

```
GET /chat/conversations?project_id={uuid}&limit=20&offset=0
```

**Response** (200)

```jsonc
{
  "conversations": [/* Conversation[] */],
  "total": 42,
  "limit": 20,
  "offset": 0
}
```

### 5.5 メッセージ送信（SSE応答）

**Request**

```jsonc
POST /chat/conversations/{conversationId}/messages
{
  "content": "字幕をもっと大きくして"
}
```

**Go 側処理フロー**

```
1. JWT 検証 → user_id 取得
2. conversation 所有権検証（user_id 一致確認）
3. user message → chat_messages INSERT (role: user, status: completed)
4. conversations.message_count++
5. assistant message → chat_messages INSERT (role: assistant, status: pending)
6. 会話履歴取得（直近20件）
7. preference_profiles 取得（user scope + project scope）
8. Redis SUBSCRIBE chat:stream:{conversation_id}（先に購読開始）
9. Redis LPUSH chat:tasks にタスク投入
10. Redis からストリーミングチャンクを受信 → Frontend SSE 中継
    初回受信時: assistant message status → 'streaming'
11. done イベント受信時:
    - assistant message content/metadata/status → 'completed'
    - conversations.message_count++
    - code_request の場合:
      minio-go で code_artifacts を MinIO に保存
      code_artifacts テーブルに INSERT
    - usage_events 記録（token使用量）
    - Redis UNSUBSCRIBE
12. error イベント受信 or タイムアウト（180秒）時:
    - assistant message status → 'failed'
    - エラー情報を metadata に記録
    - Redis UNSUBSCRIBE
```

**Frontend への SSE Response**: `Content-Type: text/event-stream`

```
data: {"type":"text_delta","content":"字幕の"}
data: {"type":"text_delta","content":"サイズを"}
data: {"type":"code_block","files":[{"path":"src/Composition.tsx","content":"...","action":"update"}]}
data: {"type":"done","message_id":"uuid","metadata":{...}}
```

**エラー SSE イベント**:

```
data: {"type":"error","code":"ERR_LLM_TIMEOUT","message":"LLM応答がタイムアウトしました"}
```

### 5.6 メッセージ履歴取得

**Request**

```
GET /chat/conversations/{conversationId}/messages?limit=50&offset=0
```

**Response** (200)

```jsonc
{
  "messages": [/* ChatMessage[] */],
  "total": 128,
  "limit": 50,
  "offset": 0
}
```

### 5.7 Go ディレクトリ構成（チャット追加分）

`backend-design.md` §14 のディレクトリ構成に追加:

```text
backend/
  internal/
    app/
      api/            # 既存: job API（SERVICE_TOKEN 認証）
      chatapi/        # 新規: chat API（JWT 認証、conversations, messages, SSE）

    domain/
      job/            # 既存: ジョブ状態遷移・エラー分類・リトライ
      chat/           # 新規: 会話エンティティ、メッセージバリデーション

    usecase/
      jobs/           # 既存
      chat/           # 新規: 会話 CRUD + メッセージ送信オーケストレーション

    infra/
      db/postgres/    # 既存 + conversations, chat_messages リポジトリ追加
      queue/redis/    # 新規: Redis タスクキュー + Pub/Sub（go-redis）
      storage/minio/  # 新規: MinIO ファイル操作（minio-go）
```

### 5.8 エラーレスポンス

`backend-design.md` §10 のエラー形式に準拠。

| HTTP Status | 状況 | コード |
|-------------|------|--------|
| 400 | 入力不正 | `bad_request` |
| 401 | JWT なし/不正 | `unauthorized` |
| 403 | 他ユーザーの会話 | `forbidden` |
| 404 | 会話/プロジェクト不存在 | `not_found` |
| 500 | 内部エラー | `internal_error` |
| 502 | Worker 通信失敗 | `upstream_error` |
| 504 | Worker タイムアウト | `gateway_timeout` |

### 5.9 Go → Python Worker 通信（Redis）

Go と Python Worker は **Redis** を介して通信する。Python Worker は HTTP サーバーを持たず、Redis Consumer として動作する。

#### 通信プロトコル

| 方向 | 方式 | Redis キー | 用途 |
|------|------|-----------|------|
| Go → Worker | `LPUSH` | `chat:tasks` | チャットタスク配信 |
| Worker → Go | `PUBLISH` | `chat:stream:{conversation_id}` | ストリーミング結果返却 |
| Go (受信側) | `SUBSCRIBE` | `chat:stream:{conversation_id}` | ストリーミング結果受信 |

#### タスクメッセージ形式（Go → Worker）

```jsonc
// Redis LPUSH chat:tasks
{
  "request_id": "uuid",
  "conversation_id": "uuid",
  "user_id": "uuid",
  "project_id": "uuid",
  "user_message": "字幕をもっと大きくして",
  "conversation_history": [/* 直近20件 */],
  "preferences": [/* preference_profiles */],
  "project_context": {
    "current_edit_plan_id": "uuid",
    "asset_ids": ["uuid"]
  }
}
```

#### ストリーミング結果形式（Worker → Go）

```jsonc
// Redis PUBLISH chat:stream:{conversation_id}
// text_delta（逐次テキスト）
{"type": "text_delta", "content": "字幕の"}

// code_block（コード生成結果）
{"type": "code_block", "files": [{"path": "src/Composition.tsx", "content": "...", "action": "update"}]}

// done（完了）
{"type": "done", "metadata": {"response_type": "chat_reply", "model": "gemma3", "token_usage": {...}}}

// error（エラー）
{"type": "error", "code": "ERR_LLM_TIMEOUT", "message": "LLM応答がタイムアウトしました"}
```

#### タイムアウト・障害対策

| 項目 | 値 |
|------|-----|
| SUBSCRIBE タイムアウト | 180秒（LLM応答待ち） |
| タスク TTL | なし（Redis List は FIFO で消費） |
| Worker 無応答検知 | 180秒以内に `done` / `error` が来なければ Go 側でタイムアウト |
| Redis 接続断 | Go 側で検知し、Frontend に SSE error イベント送信 |

### 5.10 Go 外部依存 SDK

| SDK | パッケージ | 用途 |
|-----|-----------|------|
| **PostgreSQL** | `github.com/jackc/pgx/v5` | DB接続（既存） |
| **Redis** | `github.com/redis/go-redis/v9` | タスクキュー + Pub/Sub（Go ↔ Python Worker） |
| **MinIO** | `github.com/minio/minio-go/v7` | code_artifacts 保存、生成コードファイル管理 |

#### MinIO 操作（Go 側）

チャットの `code_request` で生成されたコードを Go から直接 MinIO に保存する。

```go
// 擬似コード
// 1. 生成コードの各ファイルを MinIO にアップロード
//    キー: artifacts/{userId}/{projectId}/{codeId}/files/{path}
// 2. manifest.json を生成・アップロード
//    キー: artifacts/{userId}/{projectId}/{codeId}/manifest.json
// 3. code_artifacts テーブルに INSERT
//    object_key_prefix, object_key_manifest, bytes, sha256
```

既存の `backend-design.md` §9 MinIO パス構造に準拠。

### 5.11 追加環境変数（Go API）

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `SUPABASE_JWT_SECRET` | 必須 | - | Supabase JWT シークレット |
| `REDIS_URL` | 必須 | - | Redis 接続URL（例: `redis://localhost:6379/0`） |
| `CHAT_STREAM_TIMEOUT_SECONDS` | 任意 | `180` | ストリーミングタイムアウト |
| `ALLOWED_ORIGINS` | 必須 | - | CORS 許可オリジン（カンマ区切り） |

---

## 6. Python Worker チャットパイプライン

### 6.1 ディレクトリ構成

```
worker/src/
├── llm/
│   └── client.py              # OpenAI互換 LLMクライアント
├── chat/
│   ├── consumer.py            # Redis Consumer（BRPOP でタスク受信、PUBLISH で結果送信）
│   ├── pipeline.py            # チャットパイプライン（意図分類→要約→コード生成）
│   ├── validation.py          # LLM出力スキーマ検証 + コード静的検査
│   └── prompts/
│       ├── intent_classify.py # Gemma3: 意図分類プロンプト
│       ├── summarize.py       # Gemma3: 要件要約プロンプト
│       └── code_generate.py   # CodeLlama: コード生成プロンプト
└── pipeline/                  # 既存パイプライン（変更なし）
    └── runner.py
```

> Python Worker は HTTP サーバー（FastAPI）を持たない。Redis Consumer として常駐し、`BRPOP chat:tasks` でタスクを受信する。

### 6.2 `worker/src/llm/client.py` — LLMクライアント

```python
# 責務: OpenAI互換APIを通じたLLM呼び出し
# - AsyncOpenAI を使用（openai パッケージ）
# - base_url, model, api_key を環境変数から注入
# - ストリーミング対応（stream=True で AsyncGenerator を返す）
# - タイムアウト: LLM_TIMEOUT_SECONDS（デフォルト120秒）
# - リトライ: LLM_MAX_RETRIES（デフォルト2回）
# - 出力は dict（unknown）として返し、呼び出し元で schema validate
```

設計原則（Worker ルール準拠）:
- 外部API（LLM）の失敗は指数バックオフ
- 恒久失敗（バリデーション/入力不正）は即 failed（リトライしない）
- 外部I/O は必ず timeout を設定、無限待機禁止

### 6.3 `worker/src/chat/pipeline.py` — チャットパイプライン

```python
# 入力（Redis BRPOP chat:tasks から取得）:
#   - user_message: str
#   - conversation_history: list[dict]  # 直近N件（Go が取得して送信）
#   - preferences: list[dict]           # preference_profiles（Go が取得して送信）
#   - project_context: dict             # current_edit_plan, asset_ids 等
#   - conversation_id: str              # Redis PUBLISH チャンネル名に使用
#
# 処理:
#   1. intent_classify（Gemma3）
#      → response_type 判定
#   2. response_type == "code_request" の場合:
#      a. summarize（Gemma3）→ structured requirements
#      b. code_generate（CodeLlama）→ generated files
#      c. validate → 禁止import/API検査 + 構文チェック
#      d. validate 失敗時: リトライ（1回、短い再プロンプト）
#   3. 各ステップの中間結果を Redis PUBLISH chat:stream:{conversation_id} で送信
#
# 出力: Redis Pub/Sub 経由（text_delta / code_block / done / error）
```

パイプライン順序（既存 `runner.py` パターンに準拠）:

```
intent_classify → (summarize → code_generate → validate)
```

各ステップは独立した関数として実装し、`_run_phase` パターン（開始時刻・完了時刻・duration記録）を踏襲する。

### 6.4 `worker/src/chat/validation.py` — バリデーション

#### LLM出力スキーマ検証

- Gemma3 出力: `response_type` + `content` / `requirements` の構造を Pydantic で検証
- CodeLlama 出力: `files` 配列の構造を Pydantic で検証
- validate 失敗は自動リトライ（再プロンプト1回）、それでもダメなら `failed`

#### コード静的検査（`backend-design.md` 16.3 準拠）

| チェック項目 | 説明 |
|--------------|------|
| 禁止 import | `fs`, `child_process`, `eval`, `Function` 等 |
| 禁止 API | `fetch`（外部通信）、`localStorage`, `document.cookie` 等 |
| 構文エラー | TypeScript/JSX としてパース可能か（正規表現ベース、MVP） |
| 無限ループ候補 | `while(true)`, `for(;;)` 等のパターン |

### 6.5 `worker/src/chat/prompts/` — プロンプトテンプレート

Worker ルール準拠: `prompts/` 配下に集約し、変数注入のみ許可。直書き禁止。

| ファイル | 用途 | 注入変数 |
|----------|------|----------|
| `intent_classify.py` | 意図分類 | `user_message`, `conversation_history`, `preferences` |
| `summarize.py` | 要件要約 | `conversation_context`, `preferences` |
| `code_generate.py` | コード生成 | `requirements`, `base_code`, `constraints` |

### 6.6 `worker/src/chat/consumer.py` — Redis Consumer

```python
# Redis Consumer（常駐プロセス）
#
# メインループ:
#   1. BRPOP chat:tasks（ブロッキング取得、タイムアウト: 30秒）
#   2. タスクを JSON デシリアライズ + Pydantic validate
#   3. pipeline.run() を呼び出し
#   4. pipeline から yield されるイベントを PUBLISH chat:stream:{conversation_id}
#   5. 完了時: done イベントを PUBLISH
#   6. エラー時: error イベントを PUBLISH
#
# Graceful Shutdown:
#   SIGTERM 受信 → 現在のタスク完了を待ってから終了
```

環境変数:

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `REDIS_URL` | 必須 | - | Redis 接続URL（例: `redis://localhost:6379/0`） |
| `CHAT_TASK_QUEUE` | 任意 | `chat:tasks` | タスクキュー名 |
| `CHAT_STREAM_PREFIX` | 任意 | `chat:stream:` | Pub/Sub チャンネル接頭辞 |

---

## 7. フロントエンド統合

### 7.1 Go API 接続設定

フロントエンドから Go API のチャットエンドポイントに直接リクエストする。

```typescript
// 環境変数（.env.local）
// NEXT_PUBLIC_CHAT_API_URL=http://localhost:8080  // 開発
// NEXT_PUBLIC_CHAT_API_URL=https://api.vodai.app  // 本番（リバースプロキシ経由）
```

JWT トークンは Supabase セッションから取得し、`Authorization: Bearer` ヘッダーに付与。

### 7.2 `use-chat.ts` hook 新規作成

```typescript
// frontend/src/features/editor/hooks/use-chat.ts
//
// 責務:
//   - Go API への HTTP リクエスト + SSE 接続管理
//   - Supabase セッションから JWT 取得
//   - ストリーミングテキスト受信 → メッセージ状態更新
//   - コードブロック受信 → ワークスペースへの適用準備
//   - エラーハンドリング（接続断、タイムアウト、401時の再認証）
//
// 状態:
//   - messages: ChatMessage[]（拡張型: code_blocks フィールド追加）
//   - isStreaming: boolean
//   - error: string | null
//   - conversationId: string | null
//
// API:
//   - sendMessage(content: string): Promise<void>
//   - createConversation(projectId: string): Promise<void>
//   - loadHistory(): Promise<void>
//   - clearMessages(): void
```

### 7.3 `use-editor-ui-state.ts` TODO解消

L70 の TODO を `use-chat.ts` hook への委譲に置き換える。

```typescript
// 変更前 (L65-71):
const handleSendChatMessage = useCallback((content: string) => {
  setChatMessages(prev => [
    ...prev,
    { id: `user-${Date.now()}`, role: "user", content },
  ]);
  // TODO: ここで LLM API を呼び、応答を assistant として追加する
}, []);

// 変更後:
// use-chat.ts の sendMessage に委譲
// chatMessages の状態管理も use-chat.ts に移動
```

### 7.4 `editor-chat.tsx` 拡張

現在の `EditorChat` コンポーネントに以下を追加:

- **コードブロック表示**: assistant メッセージ内のコードを構文ハイライト表示
- **適用ボタン**: コードブロックごとに「ワークスペースに適用」ボタン
- **ストリーミング表示**: テキストが逐次追加される表示

`ChatMessage` 型の拡張:

```typescript
export type ChatMessage = {
  id: string
  role: "user" | "assistant"
  content: string
  codeBlocks?: Array<{
    path: string
    content: string
    action: "create" | "update" | "delete"
  }>
  isStreaming?: boolean
}
```

---

## 8. セキュリティ

### 8.1 認証・認可

| レイヤー | 方式 | 備考 |
|----------|------|------|
| Frontend → Go API | Supabase JWT（`Authorization: Bearer`） | Go が直接検証 |
| Go ↔ Python Worker | Redis 内部ネットワーク | Redis 自体のパスワード認証（`REDIS_URL` に含む） |
| Go API 内所有権検証 | `conversation.user_id = JWT.sub` | DB で確認 |
| Go API 内プロジェクト検証 | `project.user_id = JWT.sub` | 会話作成時 |

> Go → Worker 間は HTTP ではなく Redis を介するため、サービス間トークンは不要。Redis 自体の認証（`requirepass`）で保護する。

### 8.2 LLM出力バリデーション

| 対象 | 検証方法 | 失敗時 |
|------|----------|--------|
| Gemma3 出力 | Pydantic schema validate | リトライ1回 → failed |
| CodeLlama 出力 | Pydantic schema validate | リトライ1回 → failed |
| 生成コード | 静的検査（§6.4） | ユーザーに警告表示、適用ブロック |

### 8.3 入力サニタイズ

- ユーザーメッセージの最大長: 4000文字（Go 側で検証）
- 会話履歴の送信上限: 直近20件（トークン節約 + プロンプトインジェクション軽減）
- LLM出力は不正を前提に扱う（Worker ルール準拠）

### 8.4 CORS

Go API のチャットエンドポイントは外部からアクセスされるため、CORS 設定が必要。

```go
// 許可オリジン: ALLOWED_ORIGINS 環境変数で制御
// 開発: http://localhost:3000
// 本番: https://vodai.app
```

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `ALLOWED_ORIGINS` | 必須 | - | CORS 許可オリジン（カンマ区切り） |

---

## 9. 通信フロー

### 9.1 メッセージ送信フロー（詳細）

```
Frontend
    │ POST /chat/conversations/{id}/messages
    │ Headers: Authorization: Bearer {supabase_jwt}
    │ Body: {"content": "字幕をもっと大きくして"}
    ▼
Go API
    │ 1. JWT 検証 → user_id
    │ 2. conversation 所有権確認 (Postgres)
    │ 3. INSERT chat_messages (role=user, status=completed) (Postgres)
    │ 4. UPDATE conversations SET message_count++ (Postgres)
    │ 5. INSERT chat_messages (role=assistant, status=pending) (Postgres)
    │ 6. SELECT 会話履歴 直近20件 (Postgres)
    │ 7. SELECT preference_profiles (Postgres)
    │ 8. SUBSCRIBE chat:stream:{conversation_id} (Redis / go-redis)
    │ 9. LPUSH chat:tasks にタスク投入 (Redis / go-redis)
    ▼
Python Worker
    │ BRPOP chat:tasks (redis-py)
    │ → Gemma3 意図分類
    │ → PUBLISH chat:stream:{cid} {"type":"text_delta","content":"..."}
    │ → (code_request時) Gemma3 要約 → CodeLlama コード生成 → バリデーション
    │ → PUBLISH chat:stream:{cid} {"type":"code_block","files":[...]}
    │ → PUBLISH chat:stream:{cid} {"type":"done","metadata":{...}}
    ▼
Go API (SUBSCRIBE で受信)
    │ 10. text_delta → Frontend SSE 中継
    │     初回: UPDATE chat_messages SET status='streaming' (Postgres)
    │
    │ 11. done 受信:
    │     UPDATE chat_messages content/metadata/status='completed' (Postgres)
    │     UPDATE conversations SET message_count++ (Postgres)
    │     INSERT usage_events (Postgres)
    │     code_request の場合:
    │       PutObject で code files を MinIO に保存 (minio-go)
    │       PutObject で manifest.json を MinIO に保存 (minio-go)
    │       INSERT code_artifacts (Postgres)
    │     UNSUBSCRIBE (Redis)
    │
    │ 12. error 受信 or 180秒タイムアウト:
    │     UPDATE chat_messages SET status='failed' (Postgres)
    │     UNSUBSCRIBE (Redis)
    ▼
Frontend (SSE 受信)
    │ text_delta → メッセージ逐次表示
    │ code_block → コードブロック表示 + 適用ボタン
    │ done → ストリーミング完了
```

### 9.2 将来拡張: codegen の非同期ジョブ化

チャットのリアルタイム性を維持しつつ、重い code_request を `render_jobs` 経由の非同期ジョブにする拡張が可能:

```
chat_reply / needs_clarification → 同期（現行通り Redis Pub/Sub + SSE）
code_request → render_jobs INSERT (type=codegen) → Redis Queue → Python Worker
               Go は job status を Redis Pub/Sub or DB polling で監視し、完了時に SSE で通知
```

Redis 基盤が既に構築済みのため、この拡張は自然に行える。

---

## 10. 実装フェーズ

### Phase A: DB基盤

- [ ] `conversations` テーブル作成（Supabase マイグレーション）
- [ ] `chat_messages` テーブル作成（Supabase マイグレーション）
- [ ] ENUM追加（`chat_message_role`, `chat_message_status`）
- [ ] RLS ポリシー設定
- [ ] `updated_at` トリガー適用
- [ ] FK制約定義
- [ ] `database-design.md` 更新

### Phase B: Go インフラ基盤（Redis + MinIO SDK）

- [ ] `go get github.com/redis/go-redis/v9` — Redis SDK 導入
- [ ] `go get github.com/minio/minio-go/v7` — MinIO SDK 導入
- [ ] `internal/infra/queue/redis/` — Redis 接続 + LPUSH/BRPOP/Pub/Sub ラッパー
- [ ] `internal/infra/storage/minio/` — MinIO 接続 + PutObject/GetObject ラッパー
- [ ] Redis 接続設定（`REDIS_URL` 環境変数）
- [ ] MinIO 接続設定（既存の `MINIO_*` 環境変数を活用）
- [ ] Go ユニットテスト（Redis ラッパー、MinIO ラッパー）

### Phase C: Go チャット API（CRUD）

- [ ] Supabase JWT 検証ミドルウェア
- [ ] CORS ミドルウェア
- [ ] `internal/domain/chat/` — 会話エンティティ、バリデーション
- [ ] `internal/infra/db/postgres/` — conversations, chat_messages リポジトリ
- [ ] `internal/usecase/chat/` — 会話 CRUD ユースケース
- [ ] `internal/app/chatapi/` — HTTP ハンドラ
  - [ ] `POST /chat/conversations` — 会話作成
  - [ ] `GET /chat/conversations` — 会話一覧
  - [ ] `GET /chat/conversations/{id}` — 会話詳細
  - [ ] `DELETE /chat/conversations/{id}` — 会話削除
  - [ ] `GET /chat/conversations/{id}/messages` — メッセージ履歴
- [ ] Go ユニットテスト（domain, usecase）
- [ ] `backend-design.md` 更新

### Phase D: Worker LLMクライアント + Redis Consumer

- [ ] `worker/src/llm/client.py` — OpenAI互換クライアント
- [ ] `worker/src/chat/consumer.py` — Redis Consumer（BRPOP + PUBLISH）
- [ ] `worker/src/chat/prompts/intent_classify.py`
- [ ] `worker/src/chat/prompts/summarize.py`
- [ ] `worker/src/chat/pipeline.py` — 意図分類 + 要約パイプライン
- [ ] `worker/src/chat/validation.py` — LLM出力スキーマ検証
- [ ] Worker ユニットテスト（パイプライン、バリデーション、Consumer）

### Phase E: Go SSE ストリーミング + Worker 統合

- [ ] `POST /chat/conversations/{id}/messages` — メッセージ送信 + SSE応答
- [ ] Go: Redis SUBSCRIBE → Frontend SSE 中継
- [ ] Go: Redis LPUSH でタスク配信
- [ ] assistant message 状態遷移管理（pending → streaming → completed/failed）
- [ ] usage_events 記録
- [ ] Go 統合テスト

### Phase F: CodeLlama統合 + コード検証

- [ ] `worker/src/chat/prompts/code_generate.py`
- [ ] CodeLlama 呼び出し統合（pipeline.py 拡張）
- [ ] コード静的検査実装（validation.py 拡張）
- [ ] Go: minio-go で code_artifacts を MinIO に保存
- [ ] Go: code_artifacts テーブルに INSERT
- [ ] Worker ユニットテスト（コード生成、静的検査）

### Phase G: フロントエンド接続

- [ ] `use-chat.ts` hook 新規作成
- [ ] `use-editor-ui-state.ts` TODO解消（chatMessages を use-chat に移動）
- [ ] `editor-chat.tsx` 拡張（コードブロック表示、適用ボタン、ストリーミング）
- [ ] `ChatMessage` 型拡張
- [ ] Go API への接続設定（環境変数）
- [ ] Frontend ユニットテスト（hook）

### Phase H: 嗜好メモリ連携

- [ ] `preference_profiles` からのプロンプト注入（Go が取得して Worker に送信）
- [ ] 会話からの明示指示抽出（source: chat）
- [ ] 採用/却下ログからの学習（source: accept_reject）

---

## 11. 既存ドキュメント更新

本設計書の実装開始時に、以下のドキュメントを同一タスク内で更新する。

### 11.1 `database-design.md`

- ENUM セクションに `chat_message_role`, `chat_message_status` を追記
- コアER に `conversations`, `chat_messages` の関係を追記
- 各テーブル定義（§4.2, §4.3 相当）を追記
- 作成順リストに `conversations` → `chat_messages` を追記

### 11.2 `backend-design.md`

- §10 に `/chat/*` エンドポイント群を追記
- §10.2 認証フローに「Go が直接 JWT 検証するケース」を追記
- §11.2 環境変数一覧に `SUPABASE_JWT_SECRET`, `REDIS_URL`, `CHAT_STREAM_TIMEOUT_SECONDS`, `ALLOWED_ORIGINS` を追記
- §14 ディレクトリ構成に `chatapi/`, `domain/chat/`, `usecase/chat/`, `queue/redis/`, `storage/minio/` を追記
- §16 の plan/codegen に「Gemma3 + CodeLlama に変更」の注記を追記
- `ANTHROPIC_API_KEY` を必須から削除（セルフホストに移行）

### 11.3 `implementation-order.md`

- Phase 8（LLM対話機能）のチェックリストに本設計の Phase A〜G を反映
- Phase 8.1 の「Claude」を「Gemma3 + CodeLlama」に更新
- Phase 8.3 の「Claude API 統合」を「CodeLlama 統合」に更新
- Go Backend（Phase 5）にチャット API 関連項目を追記
