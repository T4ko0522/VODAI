# Redis 活用方針（VODAI）

## 基本方針

- **Postgres を source of truth** として扱う（ジョブ状態・ユーザーデータ・監査ログは Postgres）
- Redis は「速度が必要で揮発してもよいデータ」「非同期メッセージの受け渡し」に限定する
- Go 側が Redis とのやり取りを担当し、Frontend は直接触らない

---

## 用途一覧

### 1. ジョブキュー（最優先・設計済み）

- Next.js → Go へのジョブ投入バス
- Go → Python Worker へのタスク受け渡し
- BullMQ / Redis Streams / Redisベースのキューライブラリを想定
- 実装は `backend/internal/infra/redis/queue.go`（Job キュー）と `backend/internal/usecase/`（ジョブ制御）を参照

### 2. ジョブ進捗通知（Pub/Sub）

- Worker が進捗（例: `0% → 30% → 80% → done`）を Redis Pub/Sub に書き込む
- Go が Subscribe して SSE / WebSocket 経由で Frontend に流す
- Postgres ポーリングより低レイテンシ
- 進捗データは揮発してよい（Postgres のジョブステータスが正）

### 3. レート制限

- LLM API コール数・レンダーリクエスト数などを Redis カウンタで管理
- `INCR user:{id}:llm_calls` + `EXPIRE` で TTL つきカウンタを実装
- Postgres に書き込むと頻度が高すぎるため Redis が適切
- Go 側のミドルウェアで処理

```
INCR  user:{userId}:llm_calls
EXPIRE user:{userId}:llm_calls 60   -- 60秒ウィンドウ
```

### 4. 重複実行防止（冪等キー）

- 同一ジョブの二重投入・二重実行を防ぐ
- `SET idempotency:{jobId} 1 NX EX 3600` で原子的に確認・ロック
- Postgres の `SELECT FOR UPDATE` より高速
- Worker スケールアウト時に特に重要

### 5. 署名URL（PresignedURL）短命キャッシュ

- MinIO の署名URL生成コストを削減するため、短時間内の重複生成をスキップ
- TTL を URL 有効期限に合わせて設定
- キー例: `presigned:{userId}:{objectKey}`

### 6. Presence（将来: コラボ編集）

- 「誰が今このプロジェクトを開いているか」を管理
- TTL + heartbeat パターンで自動クリーンアップ
- 揮発してよいデータの典型

---

## Redis を使わないもの

| 用途 | 理由 |
|---|---|
| ジョブの状態遷移（queued→running→done） | Postgres が source of truth |
| ユーザー・プロジェクト・素材データ | RLS・整合性が必要 |
| 監査ログ | 永続化必須 |
| コードアーティファクト | Postgres + MinIO で管理 |

---

## 実装優先度

| 優先度 | 用途 | タイミング |
|---|---|---|
| 1 | ジョブキュー | Go Backend 本実装時 |
| 2 | ジョブ進捗 Pub/Sub | ジョブキューと同時 |
| 3 | レート制限 | LLM コスト管理が必要になった時点 |
| 4 | 重複実行防止 | Worker をスケールアウトする前 |
| 5 | 署名URL キャッシュ | アクセス頻度が高くなってから |
| 6 | Presence | コラボ編集機能を実装する時 |
