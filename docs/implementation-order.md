# VODAI 実装順序ガイド

database-design.md / product-design.md に基づく推奨実装順序。依存関係を考慮し、段階的に機能を構築する。

---

## Phase 1: 基盤インフラ

### 1.1 外部サービスセットアップ
- [x] Supabase プロジェクト作成（DB + Auth）
- [x] MinIO バケット作成
- [x] Redis インスタンス準備

### 1.2 DBスキーマ設計・作成（コアテーブル）
- [x] profiles テーブル（ユーザー拡張）
- [x] email_verifications テーブル（メール認証OTP）
- [x] projects テーブル（動画編集プロジェクト）
- [x] assets テーブル（素材：video/audio/image）
- [x] RLS ポリシー設定（キャッシュパターン使用）
- [x] updated_at 自動更新トリガー

### 1.3 DBスキーマ設計・作成（ジョブ・出力テーブル）
- [x] render_jobs テーブル（ジョブ管理）
- [x] render_outputs テーブル（生成物）

### 1.4 DBスキーマ設計・作成（嗜好・監査テーブル）
- [x] preference_profiles テーブル（嗜好メモリ）
- [x] usage_events テーブル（課金/使用量）
- [x] audit_logs テーブル（重要操作の監査）

### 1.5 DBスキーマ設計・作成（文字起こし・編集テーブル）
- [x] transcripts テーブル（Whisper結果）
- [x] subtitle_segments テーブル（字幕セグメント）
- [x] code_artifacts テーブル（Remotion Reactコード/プリセット）
- [x] edit_plans テーブル（現在の編集状態）

### 1.6 ENUM型定義
- [x] asset_type, asset_status, job_type, job_status
- [x] code_kind, artifact_format, platform
- [x] project_status, output_kind, transcript_format
- [x] preference_scope, preference_source, actor_type, usage_type

**成果物**: 接続可能なDB、ストレージ、キュー基盤

---

## Phase 2: 認証・ユーザー管理

### 2.1 Next.js プロジェクト初期化
- [x] Next.js + TypeScript + TailwindCSS + shadcn/ui セットアップ
- [x] Supabase SDK 統合（`@supabase/ssr`, `@supabase/supabase-js`）
- [x] Prisma ORM 統合（`@prisma/client`, `@prisma/adapter-pg`）
- [x] Redux Toolkit + RTK Query 統合（データフェッチング）
- [x] Zod 統合（バリデーション）
- [x] OpenAPI 型生成（`openapi-typescript`, `openapi-fetch`）

### 2.2 認証機能
- [x] SignUp / SignIn ページ（実装済み）
- [x] メール認証コード送信/検証（`/api/v1/auth/signup` → `/verify`）
- [x] 認証コード再送（`/api/v1/auth/resend`）
- [x] Password Reset
- [x] Google OAuth / GitHub OAuth
- [x] Bearer Token検証ヘルパー（`/api/v1/(lib)/auth.ts`）

**成果物**: ログイン可能なWebアプリ基盤

---

## Phase 3: コアCRUD（Next.js Backend）

### 3.0 API基盤（追加）
- [x] API Route構造（`/api/v1/`）
- [x] API共通ライブラリ（auth, prisma, apiLogger）
- [x] エラーレスポンススキーマ
- [x] RTK Query 統合パターン

### 3.1 プロジェクト管理
- [x] プロジェクト CRUD API
- [x] ダッシュボード UI（プロジェクト一覧）

### 3.2 アセット管理
- [x] MinIO 署名URL発行 API
- [x] 動画アップロード機能
- [x] アセット登録・一覧 API

### 3.3 ユーザー設定
- [ ] Settings ページ（言語、アカウント情報）
- [ ] 使用量表示 UI

**成果物**: プロジェクト・素材を管理できるダッシュボード

---

## Phase 4: Remotion統合（クライアント）

### 4.1 Remotion セットアップ
- [ ] Remotion パッケージ導入
- [ ] 基本 Composition 作成

### 4.2 DBスキーマ（編集関連）
- [x] code_artifacts テーブル作成（Phase 1.5で完了）
- [x] edit_plans テーブル作成（Phase 1.5で完了）
- [x] RLS ポリシー設定（Phase 1.5で完了）

### 4.3 プレビュー機能
- [ ] 編集画面 UI レイアウト
- [ ] Remotion Player 統合
- [ ] 素材読み込み・表示（MinIO署名URL経由）

### 4.4 プリセット機能
- [ ] プリセット定義（kind: preset）
- [ ] プリセット適用 UI
- [ ] プリセット切替・即時プレビュー
- [ ] active_preset_artifact_id 管理

### 4.5 編集状態管理
- [ ] edit_plans の is_active 管理（部分ユニーク制約）
- [ ] config（字幕ON/OFFなど）の状態管理
- [ ] 編集履歴保持

**成果物**: クライアントサイドで動画プレビューできる編集画面

---

## Phase 5: Go Backend（ジョブ管理）

MEMO
https://github.com/minio/minio-go
https://github.com/redis/go-redis

### 5.1 Go プロジェクト初期化
- [ ] Go モジュール構成
- [ ] DB 接続（Supabase Postgres）
- [ ] Redis 接続
- [ ] MinIO 接続

### 5.2 ジョブ管理システム
- [x] render_jobs テーブル作成（Phase 1.3で完了）
- [x] render_outputs テーブル作成（Phase 1.3で完了）
- [ ] 状態遷移管理（queued → running → uploading → done/failed）
- [ ] Redis Queue 投入・取得
- [ ] ロック機構（locked_by, locked_at）
- [ ] リトライ管理（attempt, max_attempts）

### 5.3 ジョブ API
- [ ] ジョブ作成エンドポイント
- [ ] ジョブ状態確認エンドポイント
- [ ] キャンセル機能（cancel_requested → cancelled）
- [ ] stale lock 検出・回復

**成果物**: ジョブを投入・管理できるバックエンド

---

## Phase 6: エクスポート機能

### 6.1 Vast.ai 連携準備
- [ ] Vast.ai API 統合
- [ ] レンダワーカー制御ロジック

### 6.2 Remotion SSR レンダリング
- [ ] レンダワーカー実装
- [ ] MinIO への出力アップロード
- [ ] DB 更新（outputURL）

### 6.3 リトライ・DLQ
- [ ] 指数バックオフ実装
- [ ] Dead Letter Queue
- [ ] UI からの再試行

**成果物**: 動画エクスポート（mp4生成）機能

---

## Phase 7: Python AI Worker

### 7.1 Python プロジェクト初期化
- [ ] Python ワーカー構成
- [ ] Redis 購読（Go からのジョブ受信）
- [ ] DB 接続（Supabase Postgres）

### 7.2 DBスキーマ（音声認識関連）
- [x] transcripts テーブル作成（Phase 1.5で完了）
- [x] subtitle_segments テーブル作成（Phase 1.5で完了）
- [ ] scenes テーブル作成（scene_id, asset_id, start_ms, end_ms, confidence, method）
- [ ] speaker_turns テーブル作成（speaker_id, asset_id, start_ms, end_ms, confidence）
- [ ] scene_transcripts テーブル作成（scene × segment 紐付け）
- [x] RLS ポリシー設定（Phase 1.5で完了）

### 7.3 シーン検出
- [ ] scenedetect 統合
- [ ] scene list 生成（start_ms, end_ms, confidence）
- [ ] scenes.json 保存

### 7.4 Whisper 文字起こし
- [ ] faster-whisper モデル統合（large-v3）
- [ ] 音声抽出（ffmpeg → 16k/mono WAV）
- [ ] segments 生成
- [ ] transcript 保存（format: srt/vtt/ass/json）
- [ ] MinIO への SRT ファイルアップロード

### 7.5 アライメント + 話者分離
- [ ] whisperx 統合（word/token 単位タイムコード）
- [ ] pyannote diarization 統合
- [ ] HFトークン管理（シークレット、キャッシュ、プリフェッチ）
- [ ] speaker_turns 生成（speaker_id, start_ms, end_ms）
- [ ] speakers.json 保存

### 7.6 マージ処理
- [ ] segment に speaker を付与（時間重なりで割当）
- [ ] scene × transcript 紐付け
- [ ] merged.json 生成

### 7.7 字幕機能
- [ ] セグメント化ロジック（start_ms, end_ms, text, confidence, speaker_id）
- [ ] subtitle_segments 保存
- [ ] 字幕プリセット連携

### 7.8 話者編集 UI
- [ ] Speaker A/B… の名称変更機能
- [ ] 話者区間の手動修正（分割・結合・再割当）
- [ ] diarization 失敗時のフォールバック（speaker 表示 OFF）

**成果物**: 自動文字起こし・話者分離・字幕生成機能

---

## Phase 8: LLM対話機能

### 8.1 対話基盤（Python）
- [ ] LLM API 統合（Claude）
- [ ] 会話状態管理
- [ ] 意図抽出ロジック
- [ ] preference_profiles からのコンテキスト取得

### 8.2 チャット UI
- [ ] LLM チャットコンポーネント
- [ ] 提案表示・差分適用 UI
- [ ] Undo 機能
- [ ] 採用/却下のフィードバック収集

### 8.3 Claude コーディングエージェント統合
- [ ] Claude API 統合
- [ ] Remotion React コード生成（kind: generated）
- [ ] code_artifacts への保存（format: tsx/json/md/zip）
- [ ] parent_id による差分管理
- [ ] テンプレート API 規約定義
- [ ] 静的検査（禁止API、安全境界）
- [ ] active_code_artifact_id の更新

**成果物**: 対話でReactコードを生成・適用できる編集機能

---

## Phase 9: 嗜好メモリ機能

### 9.1 PreferenceProfile
- [x] preference_profiles テーブル作成（Phase 1.4で完了）
- [ ] 保存項目実装
  - 字幕：フォント、縁取り、位置、1行文字数、表示タイミング
  - テンポ：平均カット長、無音カット扱い、間の取り方
  - 演出：ズーム頻度、トランジション強度、色味、BGM傾向
  - 画面：縦/横優先、PIP/分割頻度、余白感

### 9.2 学習ロジック
- [ ] 会話からの明示指示抽出（source: chat）
- [ ] 採用/却下ログからの学習（source: accept_reject）
- [ ] 手動編集傾向の分析（source: manual）
- [ ] weight（優先度）の動的更新

### 9.3 プロンプト注入
- [ ] プロファイルのプロンプト化（scope: user/project）
- [ ] tags によるフィルタリング
- [ ] 提案品質の改善検証

**成果物**: ユーザー嗜好に最適化される提案機能

---

## Phase 10: コードエディタ

### 10.1 エディタ統合
- [ ] Monaco Editor 等の統合
- [ ] シンタックスハイライト（TSX対応）
- [ ] 手動編集 → 即時プレビュー反映

### 10.2 差分表示・適用
- [ ] AI生成コードの差分表示（parent_id 参照）
- [ ] 選択的適用 UI
- [ ] code_artifacts への保存（kind: manual）

### 10.3 バンドル管理
- [ ] object_key_bundle へのアップロード（MinIO）
- [ ] sha256/etag によるバージョン管理

**成果物**: Reactコードを直接編集できるエディタ

---

## Phase 11: LP・その他ページ

### 11.1 ランディングページ
- [ ] About / Features
- [ ] Price
- [ ] Contact

### 11.2 法務・サポート
- [ ] Terms / Privacy
- [ ] Docs
- [ ] Status ページ

**成果物**: 完全なWebサイト

---

## Phase 12: 運用・監視

### 12.1 監視基盤
- [x] usage_events テーブル作成（Phase 1.4で完了）
- [x] audit_logs テーブル作成（Phase 1.4で完了）
- [ ] ジョブ監視（queue深さ、失敗率）
- [ ] レンダ監視（平均時間、成功率）
- [ ] LLM監視（トークン使用量、コスト）
- [ ] ストレージ監視（容量、エグレス）

### 12.2 使用量追跡
- [ ] usage_events 記録実装（llm_tokens, render_seconds, storage_bytes, egress_bytes）
- [ ] platform 別集計（web, api, worker）
- [ ] 課金ダッシュボード

### 12.3 レート制限
- [ ] LLM API 制限
- [ ] エクスポート API 制限

### 12.4 セキュリティ・監査
- [ ] audit_logs 記録実装（actor, action, entity_table, entity_id, diff）
- [ ] RLS（INSERT のみ許可、SELECT/UPDATE/DELETE は service role 専用）
- [ ] 2FA 対応

**成果物**: 本番運用可能なシステム

---

## 依存関係サマリ

```
Phase 1 (インフラ・DB)
    ↓
Phase 2 (認証)
    ↓
Phase 3 (CRUD) ←──────────────────┐
    ↓                              │
Phase 4 (Remotion) ───→ Phase 10 (エディタ)
    │   └─ code_artifacts, edit_plans テーブル（完了）
    ↓
Phase 5 (Go Backend)
    │   └─ render_jobs, render_outputs テーブル（完了）
    ↓
Phase 6 (エクスポート)
    ↓
Phase 7 (Python Worker)
    │   └─ transcripts, subtitle_segments テーブル（完了）
    ↓
Phase 8 (LLM対話) ───→ Phase 9 (嗜好メモリ)
    │                      └─ preference_profiles テーブル（完了）
    ↓
Phase 11 (LP) ← 並行可能
    ↓
Phase 12 (運用)
    └─ usage_events, audit_logs テーブル（完了）
```

---

## DBテーブル作成状況

| テーブル | Phase | 状態 |
|---------|-------|------|
| profiles | 1.2 | ✅ 完了 |
| email_verifications | 1.2 | ✅ 完了 |
| projects | 1.2 | ✅ 完了 |
| assets | 1.2 | ✅ 完了 |
| render_jobs | 1.3 | ✅ 完了 |
| render_outputs | 1.3 | ✅ 完了 |
| preference_profiles | 1.4 | ✅ 完了 |
| usage_events | 1.4 | ✅ 完了 |
| audit_logs | 1.4 | ✅ 完了 |
| transcripts | 1.5 | ✅ 完了 |
| subtitle_segments | 1.5 | ✅ 完了 |
| code_artifacts | 1.5 | ✅ 完了 |
| edit_plans | 1.5 | ✅ 完了 |
| scenes | 7.2 | ⬜ 未着手 |
| speaker_turns | 7.2 | ⬜ 未着手 |
| scene_transcripts | 7.2 | ⬜ 未着手 |

---

## 推奨マイルストーン

| マイルストーン | 完了Phase | 確認可能な機能 |
|--------------|----------|--------------|
| MVP α | Phase 4 | 素材アップロード + プレビュー |
| MVP β | Phase 6 | エクスポート可能 |
| MVP γ | Phase 8 | AI対話で編集可能 |
| v1.0 | Phase 10 | 全機能統合 |
| Production | Phase 12 | 本番運用開始 |
