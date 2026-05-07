# チャット機能設計書（VODAI）

## 1. 目的

エディタ上のチャットUIからユーザーが自然言語で動画編集を指示し、AIが意図を理解してRemotionコードを生成・適用するパイプラインを構築する。

---

## 2. 設計方針

### 2.1 同期チャット + 非同期コード生成

チャットは「会話理解」と「コード生成」の 2 ステップに分かれる。**会話理解は同期**で即時応答するが、**コード生成は Redis キュー経由の非同期ジョブ**として実行する。

- **会話理解 LLM**: Go API のリクエストハンドラ内で同期実行。即時にレスポンスを返す。
- **コード生成 LLM**: `code_request` のときのみ `codegen` ジョブを enqueue。Go ワーカーが Redis から消費し、結果を Redis に短期保存。
- **フロントエンドはポーリング**で完了を待ち、結果取得後に workspace に適用する。

理由:
- コード生成は LLM 呼び出しが長時間化することがあり、HTTP レスポンスを保持し続けるとタイムアウトやリソース占有のリスクがある。
- 既存の `analyze` / `plan` ジョブと同じ制御面（DB ジョブテーブル + Redis キュー + 状態遷移）に乗せて、リトライ・ステイル lock 検出・優先度制御を再利用できる。

### 2.2 LLM 責務分担

```
ユーザー発話
    ↓
  会話理解 LLM（開発: Gemma / 本番: Gemini） — 同期
    ├─ chat_reply → 通常の会話応答
    ├─ needs_clarification → 追加質問
    └─ code_request → 要件要約 + codegen ジョブ enqueue
                        ↓
                  Redis キュー (vodai:jobs:codegen)
                        ↓
                  Go コード生成ワーカー
                        ↓
                  コード生成 LLM（Gemini API）
                        ↓
                  バリデーション → CodegenStore (vodai:codegen:result:{jobId})
                        ↓
                  フロントポーリング → workspace 適用
```

- **会話理解 LLM**: 意図分類、要件構造化、嗜好メモリ参照。コードは生成しない。
- **コード生成 LLM**: 構造化された要件からRemotionコードを生成。会話は行わない。
- OpenAI互換APIで統一（Ollama / vLLM / TGI / Gemini で切り替え可能）

**注**: Python Worker は ASR・感情検出・シーン検出（ML処理）に専念。LLM チャットパイプラインには関与しない。

### 2.3 通信アーキテクチャ

```
Frontend (Next.js)
    │
    │ ① POST /api/v1/chat/messages
    │     ↓ (Next.js が Supabase JWT 検証 → service token で Go へ転送)
    │
    ▼
Go API
    │ 会話理解 LLM (sync)        → response (chat_reply / needs_clarification / code_request + codegen_job_id)
    │ code_request 時のみ:
    │   render_jobs に queued で INSERT (type=codegen)
    │
    ▼ (DB)
                ⇡ ② Worker dispatcher (DB queued → Redis LPUSH)
                ⇡ ③ Codegen executor (Redis BRPOP → Code LLM → 結果保存 + Result push)
                ⇡ ④ Result consumer (Redis BRPOP results → DB 完了状態へ)

Frontend (Next.js)
    │ ⑤ GET /api/v1/jobs/{id} を 1.5s 間隔でポーリング
    │ ⑥ status=done になったら GET /api/v1/jobs/{id}/codegen で結果取得
    │ ⑦ workspace に file 変更を適用
```

- **Frontend → Go**: Supabase JWT を Next.js が検証し、service token で Go へ転送（既存の analyze と同パターン）。
- **Go → Redis**: 既存の Job/Result キュー (`vodai:jobs:{type}` / `vodai:results:{type}`) を再利用。
- **Codegen 結果保存**: MinIO 統合まではの暫定として Redis に短期保存（`vodai:codegen:result:{jobId}`、TTL 1時間）。将来的に MinIO へ移行予定。

---

## 3. DB スキーマ

### conversations

`id`, `user_id`, `project_id`, `title`, `message_count`, `created_at`, `updated_at`

### chat_messages

`id`, `user_id`, `conversation_id`, `role`(user/assistant/system), `content`, `status`(pending/streaming/completed/failed), `metadata`(jsonb), `created_at`, `updated_at`

**metadata** には `response_type`, `model`, `code_artifact_id`, `token_usage` 等を格納。

RLS: `user_id = (SELECT auth.uid())`。Go は service role で迂回。

### render_jobs (codegen 用に再利用)

- `type = 'codegen'` で既存の `render_jobs` テーブルを使う
- `input` には `JobInput` (`user_id`, `project_id`, `workspace`, `requirements`, `relevant_files`) を JSON で格納
- 状態遷移は既存の queued → running → done/failed をそのまま使う

---

## 4. API エンドポイント

### Go API

| メソッド | パス | 用途 |
|----------|------|------|
| `POST` | `/chat/messages` | チャット送信（会話理解 LLM 同期実行 + 必要なら codegen ジョブ作成） |
| `GET` | `/jobs/{jobId}` | ジョブ状態取得（既存） |
| `GET` | `/jobs/{jobId}/codegen` | codegen 結果 JSON 取得 |
| `POST` | `/jobs/render` 等 | 既存ジョブ作成 API |

認証: service token（Next.js 経由）または Supabase JWT（HS256, `aud=authenticated`）。`backend/internal/auth/` で検証し、`Server.WithAuth` が両方を受理する。`SUPABASE_JWT_SECRET` 未設定なら JWT パスは無効化される。

### Next.js API（フロント向けプロキシ）

| メソッド | パス | 用途 |
|----------|------|------|
| `POST` | `/api/v1/chat/messages` | チャット送信プロキシ（Supabase JWT → service token） |
| `GET` | `/api/v1/jobs/{jobId}` | ジョブ状態プロキシ（所有権チェック付き） |
| `GET` | `/api/v1/jobs/{jobId}/codegen` | codegen 結果プロキシ（所有権チェック付き、Go 側 status 透過） |

認証: Supabase JWT（Cookie / Bearer）

---

## 5. レスポンスフォーマット

### `POST /chat/messages` レスポンス

```jsonc
// chat_reply
{
  "response_type": "chat_reply",
  "content": "Remotion は React で動画を作るフレームワークです"
}

// needs_clarification
{
  "response_type": "needs_clarification",
  "content": "具体的にどの色に変えたいですか？"
}

// code_request — codegen ジョブ ID が含まれる
{
  "response_type": "code_request",
  "content": "背景色を青に変更します",
  "requirements": { "summary": "...", "actions": [...] },
  "codegen_job_id": "uuid"
}
```

### `GET /jobs/{jobId}/codegen` レスポンス

| Status | 説明 | Body |
|--------|------|------|
| 200 | 完了 | `{ "files": [...], "explanation": "..." }` |
| 404 (`job_not_found`) | ジョブが存在しない | エラー JSON |
| 409 (`wrong_type`) | codegen 以外のジョブ ID | エラー JSON |
| 425 (`not_ready`) | まだ完了していない | エラー JSON + `status` |
| 410 (`result_expired`) | 完了済みだが TTL 切れ | エラー JSON |
| 422 (`job_failed`) | 失敗 / DLQ / cancelled | エラー JSON + `status` |

---

## 6. ポーリング規約

- 間隔: 1.5 秒
- タイムアウト: 180 秒（codegen ジョブの上限）
- 中断: フロント側で `AbortController` を使い、ユーザーが画面遷移した場合に解除

---

## 7. セキュリティ

- Frontend → Next.js: Supabase JWT
- Next.js → Go: service token + 所有権チェック (`job.user_id === auth.uid()`)
- Go ↔ Worker: Redis 内部ネットワーク（`requirepass` で保護）
- 会話所有権: `conversation.user_id = JWT.sub` を DB で検証
- ユーザーメッセージ最大長: 4000文字
- 会話履歴送信上限: 直近20件
- LLM出力: schema validate 必須。失敗時リトライ1回 → failed
- 生成コード: 禁止 import/API の静的検査（`fs`, `eval`, `fetch` 等）
- CORS: `ALLOWED_ORIGINS` 環境変数で制御

---

## 8. LLM 出力スキーマ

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

## 9. コンポーネント配置

| 層 | 役割 | 主なファイル |
|----|------|--------------|
| Go API | チャット同期実行 + codegen ジョブ enqueue | `backend/internal/app/api/chat_handler.go`, `backend/internal/usecase/chat/service.go` |
| Go ワーカー | codegen ジョブの dispatch + 実行 + 結果保存 | `backend/cmd/worker/main.go`, `backend/internal/usecase/codegen/service.go` |
| Redis | ジョブキュー + 結果保存 | `backend/internal/infra/redis/queue.go`, `backend/internal/infra/redis/codegen_store.go` |
| Frontend | チャット送信 + ポーリング + workspace 適用 | `frontend/src/features/editor/domains/workspace/services/chat-api.ts`, `frontend/src/features/editor/domains/layout/hooks/use-editor-ui-state.ts` |
| Frontend API | Go へのプロキシ + 認可 | `frontend/src/app/api/v1/chat/messages/route.ts`, `frontend/src/app/api/v1/jobs/[jobId]/route.ts`, `frontend/src/app/api/v1/jobs/[jobId]/codegen/route.ts` |

---

## 10. 将来的な拡張

- **MinIO 統合**: codegen 結果を MinIO の `artifacts/{userId}/{projectId}/{jobId}/` に保存し、Redis CodegenStore は廃止する。
- **SSE / WebSocket**: ポーリングを長期接続に置き換えてレイテンシを下げる選択肢がある。ただしまずはポーリングで十分な UX が得られるか確認してから判断する。
- **会話履歴永続化**: 現状は `chat_messages` テーブル設計のみで永続化未実装。会話 ID を introducing するタイミングで実装する。
