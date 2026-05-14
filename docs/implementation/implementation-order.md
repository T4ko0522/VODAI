# VODAI 実装順序ガイド

**最終同期**: 2026-05-08

---

## 完了済み

| Phase | 内容 | 完了時期 |
|-------|------|---------|
| **1. 基盤インフラ** | Supabase（DB + Auth）、MinIO、全コアテーブル（profiles, projects, render_jobs, render_outputs, code_artifacts, preference_profiles, usage_events, audit_logs, conversations, chat_messages）、RLS、ENUM、トリガー | 2026-02 |
| **2. 認証** | SignUp/SignIn、メール認証、Password Reset、Google/GitHub OAuth、Bearer Token 検証 | 2026-02 |
| **3. CRUD** | API Route 基盤、プロジェクト CRUD、MinIO 署名URL、アセット管理、Settings ページ、OpenAPI 仕様書生成 | 2026-02 |
| **4. エディタ + Remotion** | Remotion Player 統合、インブラウザバンドル（Sucrase + CDN）、タイムライン状態管理（Undo/Redo）、Monaco Editor（デバッグ用）、Workspace 保存/ロード（IndexedDB + MinIO + code_artifacts）、マルチタブ競合制御、Timeline ↔ Remotion コード双方向同期、メディア MinIO 自動アップロード、テキストプリセット定義、テキストアニメーション（enter/exit 分離）、TextOverlay Zod スキーマ + Codec 導入、ドロップシャドウ/ストロークの型安全化 | 2026-02〜04 |
| **5. Go Backend 骨格** | プロジェクト骨格（cmd/api, cmd/worker）、Job ドメイン（状態遷移表、エラー分類、バックオフ）、Job Repository（CRUD + Reconciler クエリ）、API エンドポイント（render/plan/codegen/cancel/retry）、SERVICE_TOKEN 認証、Next.js ↔ Go ブリッジ、Reconciler ループ、Graceful Shutdown、LLM チャット API（Gemini）、CORS ミドルウェア | 2026-03〜04 |
| **6. エクスポート機能** | Render Worker（Go + Remotion SSR、Docker sandbox）、MinIO 出力アップロード + render_outputs INSERT、Heartbeat 30秒 + stale lock reconciler、指数バックオフ + DLQ、UI エクスポート → 状態表示 → ダウンロード | 2026-05 |

---

## 進行中 / 次フェーズ

### Phase 5 残り: Go Backend 強化

Go の責務は `CLAUDE.md` の "Layer Responsibilities" と `.claude/rules/backend.md` を参照。

- [ ] type ごとの `input` スキーマ検証（フロント側 Zod のみ実装、Go 側は型デコードのみ・詳細スキーマ未検証）
- [x] 依存ID存在チェック（project_id 等） — `backend/internal/app/api/server.go:101`、FK 制約も `00003_projects.sql`
- [x] CORS ミドルウェア（CORS_ALLOWED_ORIGINS 環境変数で制御）
- [ ] 認証失敗を WARN ログ + メトリクス反映（WARN ログは `server.go:313,315` で実装済、メトリクスは未実装）
- [ ] Prometheus exporter（`internal/observability/metrics/` は `.gitkeep` のみ）
- [ ] JSON 構造化ログ（`logger.go:26` で `service` フィールドのみ付与、request_id / job_id / duration_ms は未統一）
- [x] DLQ 監視ログ — `backend/cmd/renderworker/main.go:147` で `MarkDLQ()` 時にログ
- [ ] 統合テスト（FOR UPDATE SKIP LOCKED、stale lock 回復、retry/dlq 遷移） — testcontainers 未導入
- [ ] API テスト（認証/入力検証/正常系） — 認証のみ実装（`auth_middleware_test.go`）、入力検証・正常系は未
- [x] **`cmd/worker/main.go` のビジネスロジックを `internal/usecase/` へ抽出** (H-R3 / M1c T-05b で完了)
  - 抽出先: `internal/usecase/dispatcher/{dispatcher,runner,tracker}.go`、`internal/usecase/codegen/executor.go`、`internal/usecase/chat/{handlers,executor,reaper}.go`
  - `cmd/worker/main.go` は 1188 行 → 100 行 (wiring + signal handling + goroutine 起動のみ) へ縮退
  - `consumeResult` 内の chat-specific retry 分岐は意図的に generic consumer 内に残置 (M2 観測性整備で再設計予定)
- [x] **エラーコード定数を `internal/domain/job/error_code.go` に集約** (H-R4 / M1a T-04 で完了)
  - `job.StaleLockErrorCode` / `job.CodegenLLMErrorCode` / `job.ChatInputErrorCode` / `job.ChatLLMErrorCode` / `job.ChatPersistErrorCode` / `job.ChatDBErrorCode` として exported
  - 値の規約は `ERR_{CLASS}_{DETAIL}` (transient / permanent / resource) に統一、`ClassifyErrorCode` で routing 可能
  - 残課題: `"ERR_CODEGEN_INPUT"` / `"ERR_CODEGEN_PERSIST"` は未集約 (`internal/usecase/codegen/executor.go` のリテラル文字列)、follow-up パッチで対処予定

---

## 未着手

### Phase 7: Python Worker 統合

> 通信方式: Redis キュー（Go LPUSH → Python BRPOP）
> ASR/感情/シーン検出のコア処理は実装済み（CLI 動作確認可能）。このフェーズではインフラ連携を実装する。

- [x] Docker Compose に Redis 追加 + Go/Python 側の Redis クライアント導入
- [x] Go: Redis LPUSH でジョブ投入（`cmd/worker/main.go` の dispatcher、`TypeAnalyze` 対応）
- [x] Python: Redis BRPOP ジョブループ + パイプライン実行 + ステータス更新（`src/job_loop.py`）
- [x] Python: MinIO アップロード（`analysis/{userId}/{projectId}/{jobId}/` に JSON 保存、job_id 込みで再分析時の上書き防止）
- [x] 感情検出 日本語 FT の検証（JVNV データセット、training/ スクリプトは実装済み）
  - JVNV test: CCC mean 0.23→0.81（大幅改善）
  - Voice Actress Corpus（未知データ）: CCC mean 0.22→0.23（ほぼ同等、neutral 悪化）
  - 課題: neutral 未学習によるバイアス。neutral 含むデータで追加 FT が必要
- [x] Worker ユニットテスト追加（`worker/tests/` に 7 ファイル、43 件パス）
- [ ] Go → Python → MinIO の E2E 連携テスト（Docker 起動での実動作確認）

### Phase 8: LLM チャット機能（A+B：非同期キュー + SSE）

設計は `docs/design/chat-design.md` を参照。リロード耐性（履歴永続 + 進行中ストリーム再接続）を実現するため、会話理解 LLM も `render_jobs` 経由の非同期ジョブ化し、生成中チャンクは Redis Pub/Sub → SSE で配信する。

> LLM（意図分類・コード生成・嗜好メモリ）は Go Backend が Gemini API を直接呼び出す。Python Worker は関与しない。

#### 完了済み
- [x] Go: CORS ミドルウェア
- [x] Go: チャット API 骨格（SERVICE_TOKEN 認証、Gemini LLM 統合）
- [x] Go: Supabase JWT 検証ミドルウェア（フロントエンド直接呼び出し対応） — `backend/internal/auth/`、`Server.WithAuth` 二段認証
- [x] Go: 同期版コード生成 LLM（Remotion React コード生成 + スキーマ検証 + 静的検査）

#### A+B（リロード耐性 + SSE）実装順
1. [x] DB: マイグレーション 00023（`conversations.last_message_at`、`chat_messages.content_storage_key` / `attempt`、メッセージ→会話の同期トリガー、`render_jobs.type` ENUM に `chat_understanding` 追加）
2. [x] Go: MinIO クライアント追加（`internal/infra/minio/client.go`）と chat 本文の `Save/Get/Delete` helper
3. [x] Go: `conversations` / `chat_messages` の repository 層（`internal/infra/db/postgres/`）と RLS 経由のクエリ
4. [x] Go: 会話 CRUD API（`POST/GET/DELETE /conversations`、`GET /conversations/{id}/messages` で content を Storage プロキシ）
5. [x] Go: `POST /chat/messages` を非同期化 — user message を保存、assistant message を pending で先行 INSERT、`chat_understanding` ジョブを enqueue
6. [x] Go: Worker に `chat_understanding` executor を追加（`backend/cmd/worker/main.go:594-848`、LLM 実行 → MinIO 保存 → DB 更新 → 結果 publish）
7. [x] Go: Redis Pub/Sub クライアント（`internal/infra/redis/chat_pubsub.go`）と SSE エンドポイント `GET /chat/messages/{messageId}/stream`（`chat_stream_handler.go:30-145`）
8. [x] Go: `code_request` 時に既存 codegen ジョブ enqueue を chat_understanding executor から呼ぶ統合（`main.go:732-776`、codegen_job_id を assistant message metadata に付与）
9. [x] Go: 7 日 TTL hard delete reaper goroutine（`runChatExpiryReaper`、Storage → DB 順）
10. [x] Next.js: 各 Go API に対応するプロキシ（`/api/v1/conversations`, `/api/v1/conversations/[id]/messages`, `/api/v1/chat/messages`, SSE プロキシ `chat/messages/[messageId]/stream`）。Supabase JWT 検証 + 所有権チェック
11. [ ] Frontend: チャット送信 → SSE 受信 → リロード復元のフロー実装、進行中 UI 状態管理
    - 現状: `frontend/src/features/editor/domains/workspace/services/chat-api.ts` の `waitForCodegenResult()` で `/api/v1/jobs/{jobId}` を 1.5s 間隔ポーリング、`isChatLoading` で pending UI 管理
    - 残: SSE (`EventSource`) 受信への切り替え、リロード時の進行中ストリーム再接続（issue #18）

#### 残タスク
- [ ] Worker: chat_understanding executor で LLM 出力チャンクを逐次 Pub/Sub publish（`backend/cmd/worker/main.go:591-593` の TODO、現状は完了時 single payload のみ）
- [ ] Frontend: ポーリングから SSE (`EventSource`) への切り替え + リロード再接続（上記 11）

### Phase 9: 嗜好メモリ

- [ ] preference_profiles からのプロンプト注入（Go が取得して LLM プロンプトに埋め込み）
- [ ] 会話での明示指示から嗜好抽出（source: chat）
- [ ] 採用/却下ログからの学習（source: accept_reject）
- [ ] weight（優先度）の動的更新

### Phase 10: LP・その他ページ

- [x] Landing ページ
- [ ] About / Features / Price / Contact
- [ ] Terms / Privacy
- [ ] Status ページ

### Phase 11: 運用・監視

- [ ] ジョブ監視（queue 深さ、失敗率）
- [ ] レンダ監視（平均時間、成功率）
- [ ] LLM 監視（トークン使用量、コスト）
- [ ] usage_events 記録実装
- [ ] audit_logs 記録実装
- [x] レート制限（認証エンドポイント: インメモリ sliding-window）
- [ ] レート制限（LLM / エクスポート API: Redis ベースに置き換え予定）

---

## 依存関係

```
完了済み (Phase 1-5 骨格 + 6)
    ↓
Phase 5 残り (Go 強化) ←── Phase 7 (Worker) は並行可能
    ↓                      ↓ Redis 基盤を共有
Phase 8 (LLM チャット: Go が LLM 直接呼出) ───→ Phase 9 (嗜好メモリ: Go が管理)
    ↓
Phase 10 (LP) ← 並行可能
    ↓
Phase 11 (運用)
```

---

## DB テーブル状況

| テーブル | 状態 |
|---------|------|
| profiles | ✅ |
| email_verifications | ✅ |
| projects | ✅ |
| render_jobs | ✅ |
| render_outputs | ✅ |
| code_artifacts | ✅ |
| preference_profiles | ✅ |
| usage_events | ✅ |
| audit_logs | ✅ |
| conversations | ✅ |
| chat_messages | ✅ |

> 音声認識結果（scenes, transcript, speakers, emotion）は MinIO に JSON 保存。DB テーブルは作成しない。

---

## マイルストーン

| マイルストーン | Phase | 確認可能な機能 |
|--------------|-------|--------------|
| セキュリティ基盤 | 横断 ✅ | proxy.ts 認証一括制御、OAuth リダイレクト検証強化、レート制限、CORS、構造化ログ + request_id |
| MVP α | 4 ✅ | 素材アップロード + プレビュー + エディタ |
| MVP β | 6 ✅ | エクスポート可能 |
| MVP γ | 8 | AI 対話で編集可能 |
| v1.0 | 9 | 嗜好学習 + 全機能統合 |
| Production | 11 | 本番運用開始 |
