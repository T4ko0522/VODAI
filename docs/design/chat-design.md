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
    ├─ chunk → Redis Pub/Sub: vodai:chat:stream:{messageId}  (インフラのみ / チャンク emit は thinking indicator)
    ├─ 完了 → Storage 保存 + chat_messages.status=completed
    │          └─ chat_reply / needs_clarification:
    │               Pub/Sub: vodai:chat:stream:{messageId}  event:done  (= 全体終端)
    └─ code_request の場合のみ:
         codegen ジョブを enqueue
         Pub/Sub: vodai:chat:stream:{messageId}  event:meta{phase:"chat_understanding_done", codegen_job_id:...}
              ↓
         vodai:jobs:codegen → Worker: コード生成 LLM
              ↓
         CodegenStore + chat_messages.metadata.code_artifact_id
              ↓
         DB: render_jobs.status=done 確定 後 (CompleteJob/FailJob 成功後に publish)
         Pub/Sub: vodai:chat:stream:{messageId}  event:done{phase:"codegen_done"}  (= 全体終端)
```

- **会話理解 LLM**: 意図分類 (`chat_reply` / `needs_clarification` / `code_request`) と要件構造化。
- **コード生成 LLM**: 構造化された要件から Remotion コードを生成。
- **同一 Pub/Sub チャネル** `vodai:chat:stream:{assistantMessageId}` で chat / codegen 両フェーズを流す。新しい SSE 接続フィールドは追加せず、`ChatEvent.Metadata` の JSON payload 内 `phase` キーで識別する。
- **OpenAI 互換 API** で統一（Gemini / Ollama / vLLM 切替可能）。
- **Python Worker は関与しない**（ASR・感情検出・シーン検出専任）。

### 2.3 通信アーキテクチャ (M1b: 統合 SSE)

M1b 以降は 1 本の EventSource で chat 理解 → codegen → 完了まで fall-through 受信する。ループポーリング (`waitForCodegenResult`) は廃止済み。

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
                ⇡    ├─ chunk → Pub/Sub (thinking indicator 用、本文 emit なし)
                ⇡    ├─ 完了 → Storage 保存 + chat_messages.status=completed
                ⇡    └─ code_request 時:
                ⇡         codegen ジョブを enqueue
                ⇡         Pub/Sub: event:meta{phase:"chat_understanding_done", codegen_job_id:...}
                ⇡         ↓ 既存 codegen パイプライン
                ⇡ ④ Result consumer (Redis BRPOP results → DB 完了状態へ)
                ⇡    └─ CompleteJob / FailJob 成功後 に Pub/Sub: event:done/failed

Frontend (Next.js)
    │ ⑤ GET /api/v1/chat/messages/{messageId}/stream で SSE 接続
    │   ─ chat 理解フェーズ ─────────────────────────────────
    │   │ event:chunk (thinking indicator, 本文は流さない)
    │   │ event:meta{phase:"chat_understanding_done"} → SSE 継続
    │   │ event:done{phase:"chat_done"}               → close (chat_reply / needs_clarification)
    │   ─ codegen フェーズ (code_request 時のみ) ─────────────
    │   │ event:meta{phase:"codegen_started"}          → (optional, UI 切り替え用)
    │   │ event:done{phase:"codegen_done"}             → close, 成果物取得へ
    │   └─ event:failed                               → close (いずれかのフェーズ失敗)
    │ ⑥ done 受信後: GET /api/v1/jobs/{codegenJobId}/codegen で成果物を 1 回取得
    │ ⑦ 完了後: GET /api/v1/conversations/{id}/messages で履歴再取得
```

- **Frontend → Go**: Supabase JWT を Next.js が検証し、service token で Go へ転送。
- **Storage**: 本文は MinIO に保存。DB は Storage パスのみ保持。
- **Redis Pub/Sub**: 生成中のチャンクを SSE にブリッジするための短命チャネル。at-most-once 保証 (Last-Event-ID 非対応)。
- **codegen 成果物は Pub/Sub に載せない**: 数十 KB の JSON ペイロードを Redis に載せないための設計判断。`event:done` 受信後に 1 回だけ `GET /jobs/{codegenJobId}/codegen` で取得する。これはポーリング廃止の対象外 (§9.4 参照)。

#### フロント実装状況: codegen 提案の確認フロー

`codegen_done` 後に取得した成果物は、フロントでは workspace へ即適用しない。`ChatMessage.proposal` に file content を含めて保持し、チャット内にファイル別 diff サマリを表示する。ユーザーが「適用」を選んだ場合のみ `applyChatCodeChanges` と timeline 同期を実行し、「破棄」では workspace を変更しない。

codegen 結果は Redis 短期保存のため失効し得る。accept/reject の判断まで成果物を再取得に依存しないよう、提案 content はフロント state 側に保持する。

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

**パターン 1: chat_reply / needs_clarification (コード生成なし)**

```
event: chunk
data: {"text": "背景色を"}

event: chunk
data: {"text": "青に変更します"}

event: done
data: {"metadata": {"phase": "chat_done"}}
```

**パターン 2: code_request → codegen 完了**

```
event: chunk
data: {"text": "背景色を青に変更するコードを生成します"}

event: meta
data: {"metadata": {"phase": "chat_understanding_done", "codegen_job_id": "uuid"}}

event: meta
data: {"metadata": {"phase": "codegen_started"}}

event: done
data: {"metadata": {"phase": "codegen_done", "codegen_job_id": "uuid"}}
```

注: `event:meta{phase:"codegen_started"}` は optional。UI の「コード生成中」表示への切り替えヒントとして emit される場合がある。

**パターン 3: chat フェーズ失敗**

```
event: failed
data: {"metadata": {"phase": "chat_failed"}, "error": "LLM error: ..."}
```

**パターン 4: codegen フェーズ失敗**

```
event: meta
data: {"metadata": {"phase": "chat_understanding_done", "codegen_job_id": "uuid"}}

event: failed
data: {"metadata": {"phase": "codegen_failed"}, "error": "codegen error: ..."}
```

**パターン 5a: codegen enqueue 失敗 — recheck 経路 (リロード後の再接続)**

リロード後に再接続し、DB の `codegen_error` フィールドを検出した場合に SSE handler が emit する。

```
event: failed
data: {"metadata": {"phase": "codegen_enqueue_failed"}, "error": "enqueue error: ..."}
```

**パターン 5b: codegen enqueue 失敗 — live 経路 (リアルタイム push 時)**

リアルタイム接続中に chat executor が codegen enqueue に失敗した場合、`event:done` の形で emit される。フロントエンドは `done` 受信時も `codegen_error` キーの有無を確認する必要がある (§9.3 の経路差異 blockquote 参照)。

```
event: done
data: {"metadata": {"phase": "chat_done", "response_type": "code_request", "codegen_error": "enqueue error: ..."}}
```

**リロード後の再接続で codegen 完了済みの場合 (パターン 2 の即時返却)**

```
event: done
data: {"metadata": {"phase": "codegen_done", "codegen_job_id": "uuid"}}
```

接続時点で DB に結果が確定済みのため、chunk なしで即座に `event:done` が返る。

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

## 9. SSE 規約

### 9.1 接続

`EventSource` で `/api/v1/chat/messages/{assistantMessageId}/stream` に接続する。認証には `withCredentials: true` (Supabase Auth Cookie) を使用する。

### 9.2 終端判定

`event:done` または `event:failed` を受信したら、クライアントは `EventSource.close()` を呼んで接続を閉じる。これらは全フェーズの終端を意味する。`metadata.phase` はクライアント側の UI 振り分けにのみ使い、接続の close 判定には使わない。

### 9.3 Metadata phase 規約

`metadata` フィールドの `phase` キーは統合 SSE のフェーズを識別する主要な手がかり。`ChatEvent` 構造体に新フィールドは追加せず、すべてのフェーズ情報は `metadata` JSON payload 内の `phase` キーで表現する。`done` / `meta` / `failed` のいずれの event 種別においても `metadata.phase` を含む。`meta` イベント受信時はフロントエンドが `metadata.phase` で種別を判定し、`codegen_job_id` が存在する場合は codegen フェーズへ移行する。

確定した `phase` 値の一覧:

| phase | event 種別 | 送信者 | 意味 |
|---|---|---|---|
| `chat_done` | done | chat executor | chat_reply / needs_clarification の正常終了 (= 全体終端) |
| `chat_understanding_done` | meta | chat executor | code_request 時の chat フェーズ完了。SSE は継続し、codegen フェーズに移行する |
| `codegen_done` | done | result consumer | codegen 正常終了 (= 全体終端)。成果物は `GET /jobs/{codegenJobId}/codegen` で取得 |
| `chat_failed` | failed | chat executor | chat フェーズの異常終了 (= 全体終端) |
| `codegen_failed` | failed | result consumer | codegen フェーズの異常終了 (= 全体終端) |
| `codegen_enqueue_failed` | failed | SSE handler (recheck) / chat executor (live) | codegen ジョブ enqueue 失敗 (= 全体終端)。silent failure の明示的報告 |
| `codegen_started` | meta | result consumer | codegen フェーズ開始 (optional)。UI の「コード生成中」表示への切り替えヒント。M1b 時点では未実装、将来の UI 改善で導入予定 |

> **`codegen_enqueue_failed` の経路差異 (M1b 時点の最終状態)**: recheck 経路 (リロード後の再接続) では SSE handler が DB の `codegen_error` フィールドを見て `event:failed{phase:"codegen_enqueue_failed"}` を emit する。live 経路 (リアルタイム push 時) では chat executor が `event:done{phase:"chat_done", codegen_error:"..."}` の形で emit する非対称な実装になっている。フロントエンドが両経路を正しく処理するには `done` イベント受信時も `codegen_error` キーの有無を確認する必要がある。この asymmetry は M1b では解消されておらず、将来のタスクで統一を検討する。

**不変条件 (invariant)**:

- `event:done` を受信した時点で、DB の状態 (`chat_messages.status` または `render_jobs.status`) は確定済みであることを保証する。フロントが直後に `GET /jobs/{codegenJobId}/codegen` を呼んでも必ず 200 が返る。この保証は codegen 完了 publish を `consumeResult` の `CompleteJob` / `FailJob` 成功後に行うことで実現している。
- SSE は **at-most-once** 保証 (Last-Event-ID 非対応、Redis Pub/Sub の特性による)。再接続後の chunk は欠落しうる。完了・失敗の終端 event はリロード時の DB 再確認 (§9.5) で必ず補完される。

### 9.4 ポーリング廃止の定義

M1b 完了により廃止されたのは**状態のループ取得 (繰り返し fetch)**。`waitForCodegenResult` (1.5s 間隔での `/jobs/{jobId}` 繰り返し呼び出し) がこれに該当し、M1b で完全削除された。

「1 回だけ取得する」`fetchCodegenResult` (`GET /api/v1/jobs/{codegenJobId}/codegen`) はポーリング廃止の対象に含まれない。これは Pub/Sub に数十 KB の JSON ペイロードを載せないための設計判断であり、ストリーミング廃止ではない。

### 9.5 リロード時の状態復元

リロードしても進行中の assistant message に再接続できる。フロントは同じ endpoint (`GET /api/v1/chat/messages/{assistantMessageId}/stream`) に再接続するだけでよく、サーバ側の recheck マシンが DB 状態を確認して適切なレスポンスを返す。

#### フロント実装状況: completed 履歴の復元

エディタ mount 時に workspace の `projectId` が確定していれば、フロントは `GET /api/v1/conversations?project_id=...&limit=1` で最新会話を取得し、その会話 ID で `GET /api/v1/conversations/{id}/messages` を取得する。`status: "completed"` の `user` / `assistant` メッセージのみ `ChatMessage[]` に復元し、`conversationIdRef` に同じ会話 ID を設定するため、リロード後の次回送信でも履歴が分断されない。

復元したメッセージには `proposal` / `timelineSnapshot` / `workspaceSnapshot` は付与しない。codegen 成果物や diff は短期保存・現在 workspace との差分に依存するため、リロード後の再構築は未対応。`pending` / `streaming` メッセージへの SSE 再接続も未対応で、現時点では completed 履歴のみを復元する。

リロード時点の状態別の動作:

| リロード時点のチャット状態 | codegen 状態 | ユーザーに見える動作 |
|---|---|---|
| chat 理解中 | — | 再接続後、chat フェーズの続きから受信 (chunk が欠落する場合あり) |
| chat 完了・codegen 進行中 | queued / running 等 | 再接続後、codegen フェーズの続き (完了通知) を受信 |
| chat 完了・codegen 完了 | done | 即座に `done{phase:codegen_done}` が返り、成果物取得へ |
| chat 完了・codegen 失敗 | failed | 即座に `failed{phase:codegen_failed}` が返る |
| chat 完了・codegen enqueue 失敗 | (ジョブなし) | 即座に `failed{phase:codegen_enqueue_failed}` が返る |
| chat 失敗 | — | 即座に `failed{phase:chat_failed}` が返る |

chunk の欠落は at-most-once の性質上許容される (§9.3 参照)。完了・失敗の終端 event は必ず届く。

### 9.6 初回フラッシュタイムアウト

サーバ側の `sseInitialFlushTimeout` は **10 分**。chat 理解フェーズ (最大 60s × retry 1 回 = 120s) と codegen フェーズ (最大 120s × retry 1 回 = 240s) の合算で約 6 分となるため、余裕を持って 10 分に設定している。M1a 時点の 5 分から M1b で延長した。

### 9.7 SSE 必須化 (M1b)

M1b のリトライ (`ea66ad8`) で `streamChatMessagePollingFallback` および `NEXT_PUBLIC_SSE_ENABLED` 環境変数はフロントエンドから完全削除された。フロントエンドは SSE 経路でのみチャット応答を受信する。polling fallback 経路は存在しない。SSE が利用できない環境のサポートは現時点では行わない。インシデント発生時の切り戻し手段は M2 以降で別途設計する。

### 9.8 キャンセルとタイムアウト

- **キャンセル**: ユーザーが画面遷移したら `EventSource.close()`。Worker 側は ctx をキャンセルして LLM 呼出を中断（render_jobs を `cancel_requested` → `cancelled` に遷移）。
- **keep-alive**: クライアント側は keep-alive コメントを 15 秒間隔で確認し、ネットワーク異常時はリロード経路に戻る。

### 9.9 手動動作確認手順（T-08 skip 中の最低保証）

T-08 (Playwright E2E) はスコープ外のため skip スケルトン状態。SSE 経路の動作確認は以下の手動手順で実施する。

**1. ローカル起動**

```bash
just docker-up        # Redis + MinIO 起動
just backend-dev      # Go API + Worker（scripts/dev.ps1 で両方起動）
just frontend-dev     # Next.js (Turbopack)
```

**2. chat_reply ケース確認**

1. ブラウザで `http://localhost:3000` を開き、エディタ画面に遷移する
2. チャット欄で「この動画のテーマは何ですか？」のような自然言語の質問を送信する
3. Chrome DevTools → Network タブ → EventStream フィルタで SSE ストリームを確認する
4. `event: done` に `data: {"metadata":{"phase":"chat_done"}}` が返ることを確認する
5. assistant メッセージがチャット欄に表示されることを確認する

**3. code_request → codegen 完了ケース確認**

1. 「背景色を青に変えて」のような編集指示を送信する
2. EventStream で以下の順序のイベントを確認する:
   - `event: meta` — `{"metadata":{"phase":"chat_understanding_done","codegen_job_id":"..."}}`
   - (codegen ジョブ実行中は keep-alive コメントが流れる)
   - `event: done` — `{"metadata":{"phase":"codegen_done","codegen_job_id":"..."}}`
3. プレビューに変更が反映されることを確認する

**4. リロード再接続確認**

1. 編集指示を送信し、SSE ストリームが開いた直後に F5 でリロードする
2. リロード後、チャット欄に進行中のメッセージが再表示されることを確認する
3. codegen 完了後、`event: done{phase:"codegen_done"}` が返ることを確認する（即時返却のケースでは chunk なしで done のみ）

**5. chat_failed / codegen_failed ケース確認**

- LLM API キーを無効にした状態でリクエストを送ると `event: failed{phase:"chat_failed"}` が返ることを確認する
- codegen enqueue に失敗するシナリオでは `event: failed{phase:"codegen_enqueue_failed"}` が返る（recheck 経路）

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
| DB | 構造化メタデータ | `supabase/migrations/00019_*.sql`, `supabase/migrations/00023_*.sql` |
| Storage | メッセージ本文 | MinIO `chat/{userId}/{projectId}/{conversationId}/{messageId}.json` |
| Go API | 会話 CRUD + チャット enqueue + SSE 配信 | `backend/internal/app/api/chat_handler.go`, `backend/internal/app/api/conversation_handler.go`, `backend/internal/app/api/chat_stream_handler.go` |
| Go usecase | LLM 実行 / ジョブ実行 | `backend/internal/usecase/chat/service.go` (LLM 実行), `backend/internal/usecase/chat/executor.go` (ジョブ実行 entry) |
| Go infra | Storage クライアント、Redis Pub/Sub | `backend/internal/infra/minio/client.go`, `backend/internal/infra/redis/chat_pubsub.go` |
| Worker | wiring + goroutine 起動 + reaper | `backend/cmd/worker/main.go` (wiring / signal handling / goroutine 起動), `runChatExpiryReaper` |
| Frontend | チャット UI + SSE 受信 + リロード復元 | `frontend/src/features/editor/domains/workspace/services/chat-api.ts`, API プロキシ `frontend/src/app/api/v1/chat/`, `/conversations/` |

---

## 13. 実装フェーズ（概略）

M1a / M1b で完了済み。詳細は `docs/implementation/implementation-order.md` Phase 8 を参照。

主要な実装ポイント:

- **会話 CRUD / チャット enqueue**: `chat_handler.go` + `conversation_handler.go` が担当
- **SSE 配信**: `chat_stream_handler.go` が 8 ケース recheck マシンを持ち、DB 状態確認後に適切なイベントを返す
- **LLM 実行**: `internal/usecase/chat/service.go` が会話理解 LLM を呼び出す
- **ジョブ実行制御**: `internal/usecase/chat/executor.go` の `Executor.Execute` が chat_understanding ジョブの lifecycle を管理
- **Worker 起動**: `cmd/worker/main.go` は wiring・signal handling・goroutine 起動のみに縮退

---

## 14. 将来的な拡張

- **MinIO 統合の codegen 結果**: 現在 Redis CodegenStore に短期保存している codegen 結果も、chat 本文と同様に MinIO 永続化へ移行する。
- **会話タイトル自動生成**: 会話の最初の数メッセージから LLM でタイトル生成。
- **会話エクスポート**: ユーザーが会話を JSON / Markdown でダウンロード。
- **嗜好メモリ**: `preference_profiles` から会話履歴を解析してプロンプトに注入（Phase 9）。
