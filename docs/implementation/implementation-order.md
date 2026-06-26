# VODAI 実装順序ガイド

**最終同期**: 2026-05-15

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
- [x] **`cmd/worker/main.go` のビジネスロジックを `internal/usecase/` へ抽出** (H-R3 / M1c で完了)
  - 抽出先: `internal/usecase/dispatcher/{dispatcher,runner,tracker}.go`、`internal/usecase/codegen/executor.go`、`internal/usecase/chat/{executor,reaper}.go`
  - `cmd/worker/main.go` は 1188 行 → 100 行 (wiring + signal handling + goroutine 起動のみ) へ縮退
  - M1b 統合時、Runner の `consumeResult` に BLOCKER-N1 publish-after-CompleteJob/FailJob を追加 (`internal/usecase/dispatcher/runner.go::publishCodegenLifecycle`)
  - `consumeResult` 内の chat-specific retry 分岐は意図的に generic consumer 内に残置 (M2 観測性整備で再設計予定)
- [x] **エラーコード定数を `internal/domain/job/error_code.go` に集約** (H-R4 / M1a T-04 で完了)
  - `job.StaleLockErrorCode` / `job.CodegenLLMErrorCode` / `job.ChatInputErrorCode` / `job.ChatLLMErrorCode` / `job.ChatPersistErrorCode` / `job.ChatDBErrorCode` として exported
  - 値の規約は `ERR_{CLASS}_{DETAIL}` (transient / permanent / resource) に統一、`ClassifyErrorCode` で routing 可能
  - 残課題: M1b の `internal/usecase/chat/executor.go` には `executorErrInputCode` 等の package-local 定数が残置 (M1a 衝突回避のため)、follow-up で `job.*` へ統一予定。`"ERR_CODEGEN_INPUT"` / `"ERR_CODEGEN_PERSIST"` (`internal/usecase/codegen/executor.go` のリテラル) も同 follow-up で集約。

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
11. [x] Frontend: チャット送信 → SSE 受信 → リロード復元のフロー実装、進行中 UI 状態管理 (M1b T-03)
    - `streamChatMessage` (EventSource ベース) を新設、`waitForCodegenResult` ループポーリングを削除し SSE 経路に統一
    - phase fall-through: `meta{phase:chat_understanding_done}` → SSE 継続、`done{phase:codegen_done}` → close
    - `NEXT_PUBLIC_SSE_ENABLED` および `streamChatMessagePollingFallback` は M1b リトライで削除済み (`ea66ad8`)、SSE 必須化
    - Vitest で SSE クライアントモック (MockEventSource) テスト 6/6 / use-editor-ui-state.test.ts 11/11 pass

#### M1b 完了タスク (2026-05-15)

- [x] **T-01b**: Worker: chat_understanding executor の LLM 出力 publish インフラ整備。codegen 完了 publish を `consumeResult` の `CompleteJob` / `FailJob` 成功後に配置し、DB 確定後に必ず publish される invariant を確保 (BLOCKER-N1 解消)
- [x] **T-02**: SSE bridge の `ChatHandler` interface 化 + 8 ケース recheck マシン実装 (`chat_stream_handler.go`)。`sseInitialFlushTimeout` を 10 分に延長

  | ケース | chat status | codegen 状態 | 動作 | テスト |
  |--------|------------|--------------|------|--------|
  | 1 | pending / streaming | — | subscribe 継続 | T-02-c1 |
  | 2 | completed | codegen_job_id なし / codegen_error なし | `done{phase:chat_done}` emit | T-02-c2, c7 |
  | 3 | completed | codegen_job_id あり / queued,running,uploading 等 | subscribe 継続 | T-02-c3a〜d, m4 |
  | 4 | completed | codegen done | `done{phase:codegen_done}` emit | T-02-c4 |
  | 5 | completed | codegen failed/dlq/cancelled | `failed{phase:codegen_failed}` emit | T-02-c5a〜c |
  | 6 | failed | — | `failed{phase:chat_failed}` emit | T-02-c6 |
  | 7 | completed (stale) | codegen_job_id なし + codegen_error なし | `done{phase:chat_done}` emit (ケース 2 と同路) | T-02-c7 |
  | 8 | completed | codegen_job_id なし + codegen_error あり | `failed{phase:codegen_enqueue_failed}` emit | T-02-c8 |
- [x] **T-03**: Frontend: ポーリングから SSE (`EventSource`) への切り替え + リロード再接続 (上記 11)
- [x] **T-05a**: chat executor を `internal/usecase/chat/executor.go` に抽出。7 interface 定義 (`ResultPusher` / `Storage` / `MessageRepository` / `EventPublisher` / `MaxAttemptsGetter` / `CodegenEnqueuer` / `DebugLogger`)。`cmd/worker/main.go` は wiring のみに縮退

#### 残タスク

- [ ] **T-08**: Playwright E2E 本実装 — ユーザー指示により M1b スコープ外。`frontend/e2e/chat-sse.spec.ts` に 3 シナリオ (`chat_reply` / `code_request→codegen` / リロード再接続) の `test.skip` スケルトンのみ存在。LLM stub サーバーの追加を含めフォロー PR で対応

### Phase 9: 嗜好メモリ

- [x] 嗜好 CRUD API + Settings UI（`/settings/preferences`、一覧 / weight 調整 / 単体・一括削除 = F-L-02 frontend スコープ）
- [x] 嗜好の手動新規作成（`POST /api/v1/preferences` + Settings の追加ダイアログ、source は `manual` 固定）
- [x] preference_profiles からのプロンプト注入（Go worker が effective_weight 上位 20 件を取得し chat 理解 LLM の user message に注入。`preference_repository.go` / `executor.go::fetchPreferences` / `prompt.go::buildPreferencesBlock`。取得失敗時は注入なしで続行）
  - 残課題: カテゴリ別グループ化・確信度ラベル表記（`preference-design.md` §6 注記参照）、codegen プロンプトへの注入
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

---

## 動画編集機能強化 (2026-05-18 提案レポート由来)

`docs/plans/2026-05-18-video-editing-features-proposal/2_plan.md` (Codex BLOCKER 反映版) で策定された 53 機能を、マイルストーン札 `M1 / M2 / M3 / Backlog` 別に追記する。**既存タスク (T-26, T-27 等) はそのまま残置 — 本セクションは追記のみ**。

### マイルストーン札の対応 (本提案独自定義)

| 札 | 対応既存マイルストーン | Phase | 期間目安 |
|----|--------------------|------|--------|
| M1 | MVP β (エクスポート可能) | 4 + 6 ✅ | 完了済 |
| M2 | MVP γ (AI 対話で編集可能) | 7 + 8 | 1〜3 ヶ月 |
| M3 | v1.0 (嗜好学習 + 全機能統合) | 9 | 3〜6 ヶ月 |
| Backlog | Production 以降 | 10 + 11 | 6 ヶ月超 |

### M2 / P0 (1〜1.5 ヶ月、半実装回収 + UI のみ Must)

- [x] F-A-02 — トラック単位ロック / ソロ / ミュート
- [ ] F-B-03 — トランジション デュレーション GUI 編集 (P1 で F-B-01 と同時実装に繰越)
- [x] F-B-05 — 映像フェード描画 (TimelineClip.fadeIn/fadeOut の半実装回収)
- [x] F-C-01 — 既存型 ClipEffects 6 種の描画実装 (`opacity` を `grayscale` に置換し描画接続)
- [x] F-D-03 — 字幕スタイルプリセット拡充 (20+ 種)
- [x] F-D-04 — 字幕の一括スタイル変更 (deep merge / text・position 保護)
- [x] F-F-04 — 自動シーン分割 (`shots.json` の `cut_points_ms` から一括分割 / single Undo)
- [x] F-G-01 — 文字起こしパネル (transcript.json UI 接続)
- [x] F-G-03 — シーン Storyboard 復活 (`initialStoryboard` 未使用パラメータ削除)
- [x] F-I-01 — エクスポート UI 整備 (4K プリセット追加 / H.265 は既存実装)

### M2 / P1 (1.5〜3 ヶ月、解析統合 Must + 構造再設計を伴う Must)

- [ ] F-B-01 — 既存型トランジション 5 種の描画実装 (難易度 L、マルチトラック構造再設計あり)
- [ ] F-D-01 — 自動字幕生成 (ASR から)
- [ ] F-E-01 — オーディオダッキング (BGM 自動下げ)
- [ ] F-E-02 — 音量ノーマライズ (LUFS、Render Worker FFmpeg)
- [ ] F-F-01 — 無音圧縮 (silence trim)
- [ ] F-F-02 — フィラーワード削除 (**条件付き Must** — Voxtral 出力スキーマ事前確認後)
- [ ] F-F-03 — ハイライト自動切り出し
- [ ] F-I-02 — SNS 縦/横 自動リフレーム (Composition 解像度可変化)
- [ ] F-K-01 — LLM 提案 Before/After 表示
- [ ] F-K-02 — 「やり直し」+ 暗黙却下学習 (嗜好更新は backend で)

### M3 (3〜6 ヶ月、Should 全件)

- [ ] F-A-01 — J / L カット
- [ ] F-A-04 — マーカー / チャプター
- [ ] F-B-02 — 追加トランジション集 (Slide / Push / Zoom / Iris)
- [ ] F-C-02 — LUT / カラーグレードプリセット
- [ ] F-C-04 — マスキング / クロップ
- [ ] F-D-02 — カラオケ風単語ハイライト (**条件付き Should** — word-level timestamp 確認後)
- [ ] F-D-05 — 字幕誤認識修正 UI
- [ ] F-E-03 — ノイズリダクション (Worker FFmpeg)
- [ ] F-E-05 — 音量エンベロープ
- [ ] F-F-05 — ワンクリック自動編集
- [ ] F-G-02 — 感情ヒートマップ
- [ ] F-G-04 — 話者色分け
- [ ] F-G-05 — イベントリスト (**条件付き Should** — events.json 中身確認後)
- [ ] F-H-01 — プロキシ生成 (低解像度プレビュー)
- [ ] F-H-03 — サムネイルストリップ
- [ ] F-I-03 — マルチプリセット書き出し
- [ ] F-K-03 — 機能候補サジェスト
- [ ] F-K-04 — 操作プレビュー (実行前ドライラン)
- [ ] F-L-01 — 嗜好順プリセット並び替え
- [ ] F-L-02 — 「これ忘れて」嗜好 Forget
- [ ] F-L-04 — 嗜好から自動ドラフト生成

### Backlog (6 ヶ月超 / Could / Won't)

#### Could (9 件)

- [ ] F-A-03 — ネスト (入れ子シーケンス)
- [ ] F-A-05 — タイムリマップ / 可変速度
- [ ] F-B-04 — トランジション プリセット集 (LLM テンプレ)
- [ ] F-C-05 — グリーンバック / クロマキー
- [ ] F-E-04 — BGM 自動選定 (シーンの感情から)
- [ ] F-H-02 — 部分プリレンダ
- [ ] F-I-04 — GIF / WebM 書き出し
- [ ] F-J-01 — プロジェクト スナップショット / リストア
- [ ] F-L-03 — 嗜好インジケータ

#### Won't (3 件、理由付き)

- F-C-03 — カラーホイール (3 way): 個人非エンジニア対象には過剰、WebGL シェーダ統合が重い
- F-J-02 — 共有リンク (Read-only): scope 外 (認証・ホスティング絡み)
- F-J-03 — リアルタイムコラボ: 個人開発・1 ユーザー前提に反する

### 全機能のマイルストーン対応確認

提案レポート 53 機能はすべて M1 / M2 / M3 / Backlog のいずれかに紐付け済。マイルストーン未対応はゼロ。詳細・根拠は `docs/plans/2026-05-18-video-editing-features-proposal/2_plan.md` を参照。
