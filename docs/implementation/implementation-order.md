# VODAI 実装順序ガイド

**最終同期**: 2026-04-11

---

## 完了済み

| Phase | 内容 | 完了時期 |
|-------|------|---------|
| **1. 基盤インフラ** | Supabase（DB + Auth）、MinIO、全コアテーブル（profiles, projects, render_jobs, render_outputs, code_artifacts, preference_profiles, usage_events, audit_logs, conversations, chat_messages）、RLS、ENUM、トリガー | 2026-02 |
| **2. 認証** | SignUp/SignIn、メール認証、Password Reset、Google/GitHub OAuth、Bearer Token 検証 | 2026-02 |
| **3. CRUD** | API Route 基盤、プロジェクト CRUD、MinIO 署名URL、アセット管理、Settings ページ、OpenAPI 仕様書生成 | 2026-02 |
| **4. エディタ + Remotion** | Remotion Player 統合、インブラウザバンドル（Sucrase + CDN）、タイムライン状態管理（Undo/Redo）、Monaco Editor（デバッグ用）、Workspace 保存/ロード（IndexedDB + MinIO + code_artifacts）、マルチタブ競合制御、Timeline ↔ Remotion コード双方向同期、メディア MinIO 自動アップロード、テキストプリセット定義、テキストアニメーション（enter/exit 分離）、TextOverlay Zod スキーマ + Codec 導入、ドロップシャドウ/ストロークの型安全化 | 2026-02〜04 |
| **5. Go Backend 骨格** | プロジェクト骨格（cmd/api, cmd/worker）、Job ドメイン（状態遷移表、エラー分類、バックオフ）、Job Repository（CRUD + Reconciler クエリ）、API エンドポイント（render/plan/codegen/cancel/retry）、SERVICE_TOKEN 認証、Next.js ↔ Go ブリッジ、Reconciler ループ、Graceful Shutdown、LLM チャット API（Gemini）、CORS ミドルウェア | 2026-03〜04 |

---

## 進行中 / 次フェーズ

### Phase 5 残り: Go Backend 強化

Go 詳細手順は `docs/implementation/go-lang-backend-implementation-order.md` を参照。

- [ ] type ごとの `input` スキーマ検証
- [ ] 依存ID存在チェック（project_id 等）
- [x] CORS ミドルウェア（CORS_ALLOWED_ORIGINS 環境変数で制御）
- [ ] 認証失敗を WARN ログ + メトリクス反映
- [ ] Prometheus exporter
- [ ] JSON 構造化ログ（service, request_id, job_id, duration_ms）
- [ ] DLQ 監視ログ
- [ ] 統合テスト（FOR UPDATE SKIP LOCKED、stale lock 回復、retry/dlq 遷移）
- [ ] API テスト（認証、入力検証、正常系）

### Phase 6: エクスポート機能

- [ ] Render Worker 実装（Node.js/TypeScript、DB polling、Remotion SSR）
- [ ] MinIO への出力アップロード + render_outputs INSERT
- [ ] Heartbeat（30秒） + stale lock 回復との連携
- [ ] 指数バックオフ + DLQ 運用
- [ ] UI からのエクスポート → 状態表示 → ダウンロード

---

## 未着手

### Phase 7: Python Worker 統合

- [ ] Go ↔ Worker のジョブ受信基盤（Redis BRPOP or DB polling）
- [ ] **ASR + 話者分離**: Voxtral 統合（faster-whisper / whisperx を置き換え）
- [ ] **感情検出**: audeering/wav2vec2-large-robust-12-ft-emotion-msp-dim → 日本語 FT
- [ ] **シーン検出**: scenedetect（既存実装を統合）
- [ ] 分析結果を MinIO に JSON 保存（scenes.json, transcript.json, speakers.json, emotion.json, merged.json）
- [ ] timestamp ベースのマージ処理（transcript + speaker + emotion + scene）

### Phase 8: LLM チャット機能

設計は `docs/design/chat-design.md` を参照。

- [x] Go: CORS ミドルウェア
- [x] Go: チャット API（SERVICE_TOKEN 認証、Gemini LLM 統合）
- [ ] Go: Supabase JWT 検証ミドルウェア（現在は SERVICE_TOKEN 認証のみ）
- [ ] Go ↔ Worker: Redis タスクキュー + Pub/Sub ストリーミング
- [ ] Worker: 会話理解 LLM 統合（Gemini 3.1 Flash Lite）— 意図分類 + 要件構造化
- [ ] Worker: コード生成 LLM 統合（Gemini 3.1 Flash Lite）— Remotion React コード生成
- [ ] Worker: LLM 出力スキーマ検証 + コード静的検査
- [ ] Frontend: use-chat.ts hook + EditorChat 拡張（SSE 受信、コードブロック表示、適用）

### Phase 9: 嗜好メモリ

- [ ] preference_profiles からのプロンプト注入（Go が取得して Worker に送信）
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
完了済み (Phase 1-5 骨格)
    ↓
Phase 5 残り (Go 強化)
    ↓
Phase 6 (エクスポート) ←── Phase 7 (Worker) は並行可能
    ↓
Phase 8 (LLM チャット) ───→ Phase 9 (嗜好メモリ)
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
| MVP β | 6 | エクスポート可能 |
| MVP γ | 8 | AI 対話で編集可能 |
| v1.0 | 9 | 嗜好学習 + 全機能統合 |
| Production | 11 | 本番運用開始 |
