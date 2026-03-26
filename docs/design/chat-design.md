# チャット機能設計書（VODAI）

## 1. 目的

エディタ上のチャットUIからユーザーが自然言語で動画編集を指示し、AIが意図を理解してRemotionコードを生成・適用するパイプラインを構築する。

---

## 2. 設計方針

### 2.1 Go 主導

チャットは CRUD ではなく **パイプライン制御** が本質。Go が制御面を担当する。

- **SSE ストリーミング**: Go の goroutine モデルで長時間接続を管理
- **ジョブ制御との一貫性**: plan/codegen ジョブと同じ制御面
- **状態遷移**: メッセージの `pending → streaming → completed` は Go の責務

### 2.2 LLM 責務分担

```
ユーザー発話
    ↓
  会話理解 LLM（開発: Gemma / 本番: Gemini）
    ├─ chat_reply → 通常の会話応答
    ├─ needs_clarification → 追加質問
    └─ code_request → 要件要約を生成
                        ↓
                  コード生成 LLM（Gemini API）
                        ↓
                  バリデーション → code_artifacts 保存
```

- **会話理解 LLM**: 意図分類、要件構造化、嗜好メモリ参照。コードは生成しない
- **コード生成 LLM**: 構造化された要件からRemotionコードを生成。会話は行わない
- OpenAI互換APIで統一（Ollama / vLLM / TGI / Gemini で切り替え可能）
- **Go が LLM を直接呼び出す**（Redis 中継不要。SSE ストリーミングが効率的）

### 2.3 通信アーキテクチャ

```
Frontend (Next.js)
    │ POST /chat/conversations/{id}/messages (Bearer JWT)
    │ SSE 応答受信
    ▼
Go API (JWT 検証 → DB 保存 → LLM 呼び出し → SSE 返却)
    │                              │
    │ OpenAI互換 API               │ MinIO (minio-go)
    ▼                              ▼
LLM Provider                     MinIO (code_artifacts)
  (Ollama / Gemini / vLLM)
```

- Frontend → Go: Supabase JWT で直接認証（Next.js を経由しない）
- Go → LLM: OpenAI互換 HTTP API（`/v1/chat/completions`）で直接通信
- 環境変数で開発/本番のモデル・エンドポイントを切り替え

**注**: Python Worker は ASR・感情検出・シーン検出（ML処理）に専念。LLM チャットパイプラインには関与しない。

---

## 3. DB スキーマ

### conversations

`id`, `user_id`, `project_id`, `title`, `message_count`, `created_at`, `updated_at`

### chat_messages

`id`, `user_id`, `conversation_id`, `role`(user/assistant/system), `content`, `status`(pending/streaming/completed/failed), `metadata`(jsonb), `created_at`, `updated_at`

**metadata** には `response_type`, `model`, `code_artifact_id`, `token_usage` 等を格納。

RLS: `user_id = (SELECT auth.uid())`。Go は service role で迂回。

---

## 4. Go API エンドポイント

| メソッド | パス | 用途 |
|----------|------|------|
| `POST` | `/chat/conversations` | 会話作成 |
| `GET` | `/chat/conversations` | 会話一覧 |
| `GET` | `/chat/conversations/{id}` | 会話詳細 |
| `DELETE` | `/chat/conversations/{id}` | 会話削除 |
| `POST` | `/chat/conversations/{id}/messages` | メッセージ送信（SSE応答） |
| `GET` | `/chat/conversations/{id}/messages` | メッセージ履歴 |

認証: Supabase JWT（Go が直接検証、HS256）

---

## 5. SSE ストリーミング

```
data: {"type":"text_delta","content":"字幕の"}
data: {"type":"code_block","files":[{"path":"src/Composition.tsx","content":"...","action":"update"}]}
data: {"type":"done","message_id":"uuid","metadata":{...}}
data: {"type":"error","code":"ERR_LLM_TIMEOUT","message":"..."}
```

タイムアウト: 180秒（`done` / `error` が来なければ Go 側で打ち切り）

---

## 6. セキュリティ

- Frontend → Go: Supabase JWT
- Go ↔ Worker: Redis 内部ネットワーク（`requirepass` で保護）
- 会話所有権: `conversation.user_id = JWT.sub` を DB で検証
- ユーザーメッセージ最大長: 4000文字
- 会話履歴送信上限: 直近20件
- LLM出力: Pydantic schema validate 必須。失敗時リトライ1回 → failed
- 生成コード: 禁止 import/API の静的検査（`fs`, `eval`, `fetch` 等）
- CORS: `ALLOWED_ORIGINS` 環境変数で制御

---

## 7. LLM 出力スキーマ

### 会話理解 LLM 出力

```jsonc
{
  "response_type": "chat_reply" | "needs_clarification" | "code_request",
  "content": "応答テキスト",
  "requirements": { /* code_request 時のみ */ }
}
```

### コード生成 LLM 出力

```jsonc
{
  "files": [
    { "path": "src/Composition.tsx", "content": "...", "action": "create" | "update" | "delete" }
  ],
  "explanation": "変更内容の説明"
}
```
