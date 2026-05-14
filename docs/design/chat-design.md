# チャット機能設計書（VODAI）

## 1. 目的

エディタ上のチャットUIからユーザーが自然言語で動画編集を指示し、AIが意図を理解してRemotionコードを生成・適用するパイプラインを構築する。**ページをリロードしても会話履歴は失われず、進行中の応答も裏で生成され続ける**ことを保証する。

---

## 2. 設計方針

### 2.1 全 LLM ステップを Redis キューで非同期化

会話理解とコード生成の両方を **`render_jobs` 経由の非同期ジョブ**として実行する。HTTP リクエストはジョブを enqueue するだけで即座にレスポンスを返し、生成中のチャンクは **Redis Pub/Sub → SSE** でフロントへ配信する。

理由（リロード耐性）:
- 同期実装は HTTP コネクション切断 = 処理中断と同義になる。リロードすると LLM 呼出も止まり、ユーザーは応答を見逃す。
- 非同期化すれば worker が独立に走り続け、フロントは「進行中の message_id」を再取得 → SSE 再接続するだけで途中から復帰できる。
- 既存の `render_jobs` + Redis ジョブキュー + 状態遷移を再利用できる（`codegen` と同じ制御面）。

### 2.2 LLM 責務分担

```
ユーザー発話
    ↓
  POST /chat/messages (HTTP は即時 message_id を返して切断)
    ↓
  Redis: vodai:jobs:chat_understanding
    ↓
  Worker: 会話理解 LLM ストリーム
    ├─ chunk → Redis Pub/Sub: vodai:chat:stream:{messageId}
    └─ 完了 → Storage 保存 + chat_messages.status=completed
                ↓
              code_request の場合のみ codegen ジョブを enqueue
                ↓
              vodai:jobs:codegen → Worker: コード生成 LLM
                ↓
              CodegenStore + chat_messages.metadata.code_artifact_id
                ↓
              Pub/Sub: vodai:chat:stream:{messageId} (codegen 完了通知)
```

- **会話理解 LLM**: 意図分類 (`chat_reply` / `needs_clarification` / `code_request`) と要件構造化。
- **コード生成 LLM**: 構造化された要件から Remotion コードを生成。
- **OpenAI 互換 API** で統一（Gemini / Ollama / vLLM 切替可能）。
- **Python Worker は関与しない**（ASR・感情検出・シーン検出専任）。

### 2.3 通信アーキテクチャ

```
Frontend (Next.js)
    │ ① POST /api/v1/chat/messages
    │     (Next.js が Supabase JWT 検証 → service token で Go へ転送)
    ▼
Go API
    │ user メッセージを Storage 保存 + chat_messages に role=user, status=completed で INSERT
    │ assistant メッセージを role=assistant, status=pending で INSERT (id 確定)
    │ chat_understanding ジョブを render_jobs に queued で INSERT
    │ レスポンス: { user_message_id, assistant_message_id, job_id }
    ▼ (DB)
                ⇡ ② Worker dispatcher (DB queued → Redis LPUSH)
                ⇡ ③ Chat understanding executor (Redis BRPOP → LLM stream)
                ⇡    ├─ chunk → Pub/Sub: vodai:chat:stream:{messageId}
                ⇡    ├─ 完了 → Storage 保存 + chat_messages.status=completed
                ⇡    └─ code_request 時: codegen ジョブを enqueue (既存パイプライン)
                ⇡ ④ Result consumer (Redis BRPOP results → DB 完了状態へ)

Frontend (Next.js)
    │ ⑤ GET /api/v1/chat/messages/{messageId}/stream で SSE 接続
    │   - Pub/Sub から流れてくる chunk をそのまま受信
    │   - status=completed なら Storage の本文を一発返却して close
    │ ⑥ 完了したら GET /api/v1/conversations/{id}/messages で履歴再取得
```

- **Frontend → Go**: Supabase JWT を Next.js が検証し、service token で Go へ転送。
- **Storage**: 本文は MinIO に保存。DB は Storage パスのみ保持。
- **Redis Pub/Sub**: 生成中のチャンクを SSE にブリッジするための短命チャネル。
- **既存 codegen パイプラインは再利用**: code_request 時にこれまで通り codegen ジョブを enqueue する。

### 2.4 リロード耐性

リロードされた瞬間:
1. SSE コネクションは切断される。
2. Worker は引き続き処理を継続（ジョブは render_jobs / Redis キューに残る）。
3. フロントは再マウント時に `GET /conversations/{id}/messages` で履歴復元。
4. `status` が `pending` または `streaming` のメッセージがあれば、それに対して `GET /chat/messages/{id}/stream` を再接続。
5. SSE エンドポイントは「既に完了済みなら Storage の本文を一括返却して close」「進行中なら Pub/Sub を購読」のどちらかを返す。

これによりユーザーから見ると「リロードしても続きが見える」体験になる。

---

## 3. DB スキーマ

### 3.1 既存テーブル（`supabase/migrations/00019_conversations_and_chat_messages.sql`）

```sql
conversations (id, user_id, project_id, title, message_count, created_at, updated_at)
chat_messages (id, user_id, conversation_id, role, content, status, metadata, created_at, updated_at)
```

### 3.2 新マイグレーション 00023_chat_storage_and_ttl

A+B 実装のため以下を変更する:

```sql
-- conversations: TTL 起点となる last_message_at を追加
ALTER TABLE conversations
  ADD COLUMN last_message_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX conversations_last_message_at_idx
  ON conversations (last_message_at);

-- chat_messages: 本文を Storage に逃がし、リトライ世代管理を追加
ALTER TABLE chat_messages
  ADD COLUMN content_storage_key text,
  ADD COLUMN attempt int NOT NULL DEFAULT 0;

-- 既存の content NOT NULL を NULL 許可化（status=pending 時は本文がまだ無い）
ALTER TABLE chat_messages
  ALTER COLUMN content DROP NOT NULL;

-- メッセージ追加・更新で conversations.last_message_at と message_count を同期するトリガー
CREATE FUNCTION chat_messages_update_conversation()
RETURNS trigger AS $$
BEGIN
  UPDATE conversations
  SET last_message_at = NEW.created_at,
      message_count = message_count + 1
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER chat_messages_after_insert
  AFTER INSERT ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION chat_messages_update_conversation();
```

> **注**: `content` カラムは「短い chat_reply はそのまま DB に持ち、長文や code_request は Storage に置く」のような将来の最適化余地として残す。基本方針としては `content_storage_key` を主、`content` は migration 完了後に DROP する選択肢もある（後続 migration で判断）。

### 3.3 RLS

既存の `user_id = (SELECT auth.uid())` ポリシーをそのまま再利用。Go Backend は service role で迂回する。

---

## 4. Storage 配置

```
chat/{userId}/{projectId}/{conversationId}/{messageId}.json
```

中身:
```jsonc
{
  "content": "Remotion は React で動画を作るフレームワークです",
  "raw_llm_output": "...", // 検証前の生 LLM 出力（デバッグ用、optional）
  "tokens": { "input": 120, "output": 80 },
  "model": "gemini-2.0-flash",
  "duration_ms": 1820,
  "response_type": "chat_reply" // chat_reply | needs_clarification | code_request
}
```

- バケット: 既存の MinIO バケットを再利用（`MINIO_BUCKET`）。
- 取得方式: API プロキシ（フロントから署名 URL は使わない）。理由はサイズが小さい (数 KB) ため、署名 URL 往復より一括返却が速い。

---

## 5. TTL（7 日 hard delete）

### 5.1 起点と期間
- 起点: `conversations.last_message_at`
- 期間: 7 日
- 削除: hard delete（行 + Storage オブジェクト両方）

### 5.2 削除手順（Worker の reaper goroutine）

```
1h ごとに:
  SELECT id FROM conversations
   WHERE last_message_at < now() - INTERVAL '7 days'
   LIMIT 100;
  各 conversation について:
    SELECT id FROM chat_messages WHERE conversation_id = ?
    1. Storage の content オブジェクトを削除（chat/.../{messageId}.json）
    2. chat_messages を DELETE (CASCADE で完結)
    3. conversations を DELETE
  失敗時はログ出力して次サイクルでリトライ
```

- **削除順は Storage → DB**: DB を先に消すと孤児オブジェクトが追跡不能になる。Storage 失敗時は DB 行が残るので次の reaper で再試行できる。
- **手動削除も hard delete に統一**: ユーザーが「会話を削除」した場合も同じパスを通る。

### 5.3 失敗時の冪等性
- Storage オブジェクトが既に存在しない場合は成功扱い。
- DB DELETE は CASCADE のため `conversation_id` が消えれば `chat_messages` も自動削除。

---

## 6. ジョブ型

`render_jobs.type` に以下を追加する（既存 ENUM `job_type` を ALTER）:
- `chat_understanding`: 会話理解 LLM ジョブ
- `codegen`: コード生成 LLM ジョブ（既存）

`chat_understanding` の `input` JSON:
```jsonc
{
  "user_id": "...",
  "project_id": "...",
  "conversation_id": "...",
  "assistant_message_id": "...",
  "user_message": "背景色を青に変えて",
  "workspace": { /* 現在のファイル構成、要件抽出に必要 */ },
  "history": [ /* 直近 20 件の messages（content は API 側で Storage から fetch して埋める） */ ]
}
```

---

## 7. API エンドポイント

### 7.1 Go API

| メソッド | パス | 用途 |
|----------|------|------|
| `POST` | `/conversations` | 新規会話作成（`project_id`, optional `title`） |
| `GET` | `/conversations?project_id=` | プロジェクトごとの会話一覧（更新日時 desc） |
| `DELETE` | `/conversations/{id}` | 会話削除（hard delete、Storage と DB 両方） |
| `GET` | `/conversations/{id}/messages` | メッセージ一覧（content を Storage から fetch して同梱） |
| `POST` | `/chat/messages` | チャット送信（user message 保存 + assistant message を pending で作成 + chat_understanding ジョブ enqueue） |
| `GET` | `/chat/messages/{messageId}/stream` | SSE: 進行中チャンク配信 or 完了済み一括返却 |
| `GET` | `/jobs/{jobId}` | 既存：ジョブ状態取得 |
| `GET` | `/jobs/{jobId}/codegen` | 既存：codegen 結果 |

認証: service token（Next.js 経由）または Supabase JWT（直接呼び出し時）。

### 7.2 Next.js プロキシ

各 Go API に対応するプロキシを `frontend/src/app/api/v1/` 配下に配置。SSE もプロキシし、Supabase JWT 検証 + 所有権チェック後に Go へ転送する。

---

## 8. レスポンスフォーマット

### `POST /chat/messages` 即時応答

```jsonc
{
  "conversation_id": "uuid",
  "user_message_id": "uuid",         // 保存済み
  "assistant_message_id": "uuid",    // pending で先行 INSERT
  "job_id": "uuid"                   // chat_understanding job
}
```

### `GET /chat/messages/{messageId}/stream` (SSE)

各 event の詳細仕様は **§9 SSE Event Contract** を正とする。以下は代表例。

進行中 (chunk → meta → done):

```
event: chunk
data: {"type":"chunk","content":"背景色を"}

event: chunk
data: {"type":"chunk","content":"青に変更します"}

event: meta
data: {"type":"meta","metadata":{"response_type":"code_request","codegen_job_id":"uuid"}}

event: done
data: {"type":"done","status":"completed","content":"...","metadata":{...}}
```

すでに完了済み (DB fast-path):
```
event: done
data: {"type":"done","status":"completed","content":"...","metadata":{...}}
```

失敗時:
```
event: failed
data: {"type":"failed","status":"failed","error":"...","error_code":"ERR_TRANSIENT_CHAT_LLM","metadata":{...}}
```

### `GET /conversations/{id}/messages`

```jsonc
{
  "messages": [
    {
      "id": "uuid",
      "role": "user",
      "status": "completed",
      "content": "...",         // API が Storage から取得して同梱
      "created_at": "2026-05-07T..."
    },
    {
      "id": "uuid",
      "role": "assistant",
      "status": "completed",
      "content": "...",
      "metadata": { "response_type": "code_request", "code_artifact_id": "..." },
      "created_at": "2026-05-07T..."
    }
  ]
}
```

---

## 9. SSE Event Contract

このセクションは worker (publisher) / Go API (bridge) / frontend (subscriber) の三者が共有する正の契約。差分が出たら **このドキュメントを正**として実装側を直す。

### 9.1 Redis Pub/Sub channel

- **チャネル名**: `vodai:chat:stream:{messageId}` (定数: `infraredis.ChatStreamChannelPrefix` + assistant message id)
- **publish 主体**: worker (`cmd/worker` の chat_understanding executor)。codegen 完了通知のみ Go API 側でも publish しうる
- **subscribe 主体**: Go API の SSE handler (`internal/app/api/chat_stream_handler.go`)。
- **メッセージ寿命**: Pub/Sub なので **存続中の subscriber にのみ届く**。再接続ギャップ中の publish は **失われる** (best effort 方針、§9.5 参照)。

### 9.2 Event types

`event:` 行で SSE event を識別する。サーバ実装は `infraredis.ChatEventType` を 1:1 で SSE event 名に写す:

| event | 用途 | 終端か |
|---|---|---|
| `chunk` | 部分コンテンツの delta (LLM ストリーミング途中) | × |
| `meta` | メタデータ更新 (`response_type` / `codegen_job_id` 等) | × |
| `done` | 正常終了。完全な content と metadata を含む | ◯ |
| `failed` | 異常終了。error と error_code を含む | ◯ |

終端 event 受信後、サーバは接続を close する。クライアントは EventSource の自動再接続を無効化するか、サーバ side で 200 を返したまま接続を維持する形を取る (現状実装は close)。

### 9.3 Event data payload

すべての event の `data:` 行は **`infraredis.ChatEvent` を JSON シリアライズしたオブジェクト 1 個**。フィールドは下表のとおり; **送信側が不要なフィールドは省略 (`omitempty`) してよい**:

| field | 型 | chunk | meta | done | failed | 説明 |
|---|---|---|---|---|---|---|
| `type` | string | 必須 | 必須 | 必須 | 必須 | event 種別。`event:` 行と同値 |
| `content` | string | 必須 | — | 必須 | — | chunk は delta、done は full content |
| `status` | string | — | — | 必須 | 必須 | `chat_messages.status` の値 (`completed` / `failed`) |
| `metadata` | object | — | 必須 | 任意 | 任意 | `response_type` / `codegen_job_id` / `error_code` 等 |
| `error` | string | — | — | — | 必須 | 人間可読の失敗理由 |
| `error_code` | string | — | — | — | 必須 | `internal/domain/job/error_code.go` 定義のコード |

**互換性ポリシー**: schema 外の field はサーバ・クライアントとも **無視する** (`json.Decoder` のデフォルト挙動)。worker 側で新フィールドを足してから handler / frontend が追従する順序での roll-out を許容する。

### 9.4 SSE id / retry の取扱い

- **`id:` 行**: 使用しない。Pub/Sub では Last-Event-ID による補完が成立しないため、id を発行する意味がない (§9.5 参照)。
- **`retry:` 行**: サーバから指示しない。クライアント (`EventSource`) の標準 3s 再接続をそのまま使う。

### 9.5 再接続方針 — best effort

VODAI は **best effort モデル** を採用する。Redis Pub/Sub の特性 (subscriber 不在時のメッセージは破棄) を前提に、次の二段構えで「最終的なロスト」をゼロに保つ:

1. **進行中 chunk は欠落許容**: ネットワーク断・タブ復帰時に未受信の chunk は失われる。`EventSource` の自動再接続後、サーバは下の DB fast-path に分岐する。
2. **完了済みは DB から full payload 復元**: 再接続時にハンドラは `chat_messages.status` を確認し、`completed` なら Storage から本文を取得して `event: done` を 1 発返却、`failed` なら `event: failed` を返却する。pending / streaming のみ Pub/Sub を購読する。

**この方針が崩れる条件と影響**:
- chunk 単位のリアルタイム描画は再接続中の数秒分だけ歯抜けになる。ユーザーは違和感を覚えるが、最終結果は欠けない。
- 完全な chunk 復元が必要になった場合は **Redis Streams への移行が必要**。Pub/Sub のままでの後付け補完は不可能であることを記録しておく (`[[project_worker-architecture]]` のチャネル選定と地続き)。

**race 回避**:
- ハンドラは「DB 状態確認 → subscribe → 再度 DB 状態確認」の三段で、初回チェックと subscribe の間に worker が完了した場合の取りこぼしを防ぐ。

### 9.6 Keep-alive とタイムアウト

- **keep-alive**: SSE comment `:keepalive\n\n` を **15 秒間隔** で送信する (`sseKeepAliveInterval`)。中継プロキシのアイドル切断回避が目的。
- **初回フラッシュタイムアウト**: 進行中ストリームに subscribe してから 5 分 (`sseInitialFlushTimeout`) で接続を閉じる。クライアント側で `EventSource` の標準再接続が走り、§9.5 のフロー (DB fast-path or 再 subscribe) で復帰する。

### 9.7 キャンセル

- **ユーザー操作**: 画面遷移・タブ閉鎖時に `EventSource.close()`。Pub/Sub subscriber が解放されるだけで worker は止まらない (worker は別ジョブとして走り続け、結果は DB に書かれる)。
- **明示キャンセル**: 必要になれば `render_jobs` を `cancel_requested` → `cancelled` に遷移させる API を別途用意する (現状は未実装)。

### 9.8 接続フロー (簡易シーケンス)

```
Client                Go API                       Redis Pub/Sub          Worker
  │ GET /stream         │                                                    │
  │ ──────────────────▶ │                                                    │
  │                     │ 1) DB: messages.GetByID                            │
  │                     │   completed → emit event:done (DB fast-path) ──────│
  │                     │   failed    → emit event:failed (DB fast-path) ────│
  │                     │   pending/streaming:                               │
  │                     │ 2) SUBSCRIBE vodai:chat:stream:{messageId} ───────▶│
  │                     │ 3) DB recheck (race close)                         │
  │                     │ 4) Pub/Sub → SSE bridge                            │
  │ ◀─── event:chunk ◀──┼───────────── Publish ──────────────────────────────│ (chunk)
  │ ◀─── event:meta  ◀──┼───────────── Publish ──────────────────────────────│ (meta)
  │ ◀─── event:done  ◀──┼───────────── Publish ──────────────────────────────│ (terminal)
  │ (close)             │                                                    │
```

---

## 10. セキュリティ

- **認証**: Frontend → Next.js は Supabase JWT、Next.js → Go は service token。
- **所有権**: `conversation.user_id = JWT.sub` を Next.js プロキシで検証。Go は service role で迂回するが、`render_jobs.user_id` の整合性チェックは行う。
- **ユーザー入力上限**: メッセージ 4000 文字、履歴送信 20 件まで。
- **LLM 出力**: schema validate 必須。失敗時は worker が 1 回リトライ → なお失敗で `chat_messages.status=failed`。
- **生成コード**: 禁止 import / API の静的検査（`fs`, `eval`, `fetch` 等）は codegen 側で実施（既存）。
- **Storage パス検証**: `chat/{userId}/...` の userId が JWT.sub と一致することを Go 側で確認してから取得。
- **CORS**: `CORS_ALLOWED_ORIGINS` で制御（既存）。

---

## 11. LLM 出力スキーマ

### 会話理解 LLM 出力

```jsonc
{
  "response_type": "chat_reply" | "needs_clarification" | "code_request",
  "content": "応答テキスト",
  "requirements": { /* code_request 時のみ */ },
  "relevant_files": [ /* code_request 時の対象ファイル候補 */ ]
}
```

### コード生成 LLM 出力（codegen ジョブの結果）

```jsonc
{
  "files": [
    { "path": "src/Composition.tsx", "content": "...", "action": "create" | "update" | "delete" }
  ],
  "explanation": "変更内容の説明"
}
```

---

## 12. コンポーネント配置

| 層 | 役割 | 主なファイル |
|----|------|--------------|
| DB | 構造化メタデータ | `supabase/migrations/00019_*.sql`, `supabase/migrations/00023_*.sql` (新規) |
| Storage | メッセージ本文 | MinIO `chat/{userId}/{projectId}/{conversationId}/{messageId}.json` |
| Go API | 会話 CRUD + チャット enqueue + SSE 配信 | `backend/internal/app/api/chat_handler.go`, `backend/internal/app/api/conversation_handler.go` (新規), `backend/internal/app/api/sse_handler.go` (新規) |
| Go usecase | チャット理解ジョブの実行 | `backend/internal/usecase/chat_understanding/service.go` (新規)（既存 `chat/service.go` をリネーム） |
| Go infra | Storage クライアント、Redis Pub/Sub | `backend/internal/infra/minio/client.go` (新規), `backend/internal/infra/redis/chat_pubsub.go` (新規) |
| Worker | chat_understanding ジョブ実行 + reaper | `backend/cmd/worker/main.go` の executor goroutine 追加, `runChatExpiryReaper` 追加 |
| Frontend | チャット UI + SSE 受信 + リロード復元 | `frontend/src/features/editor/domains/chat/` (再構成), API プロキシ `frontend/src/app/api/v1/chat/`, `/conversations/` |

---

## 13. 実装フェーズ（概略）

詳細は `docs/implementation/implementation-order.md` を参照。

1. マイグレーション 00023（last_message_at, content_storage_key, attempt, トリガー）
2. Go: MinIO クライアント + chat 本文の保存/取得 helper
3. Go: 会話 CRUD API（`/conversations`, `/conversations/{id}/messages`）
4. Go: `chat_understanding` ジョブ型を追加 + Worker の executor 実装
5. Go: Redis Pub/Sub クライアント + SSE エンドポイント
6. Go: chat 削除 API + reaper goroutine（7d TTL）
7. Frontend: API プロキシ + チャット送信 + SSE 受信 + リロード復元
8. Frontend: 進行中/完了 UI 状態管理

---

## 14. 将来的な拡張

- **MinIO 統合の codegen 結果**: 現在 Redis CodegenStore に短期保存している codegen 結果も、chat 本文と同様に MinIO 永続化へ移行する。
- **会話タイトル自動生成**: 会話の最初の数メッセージから LLM でタイトル生成。
- **会話エクスポート**: ユーザーが会話を JSON / Markdown でダウンロード。
- **嗜好メモリ**: `preference_profiles` から会話履歴を解析してプロンプトに注入（Phase 9）。
