# VODAI 実装順序ガイド

database-design.md / product-design.md / backend-design.md に基づく推奨実装順序。依存関係を考慮し、段階的に機能を構築する。

**最終同期**: 2026-02-24（コードベース現状に合わせてチェックリストを更新）

---

## Phase 1: 基盤インフラ

### 1.1 外部サービスセットアップ
- [x] Supabase プロジェクト作成（DB + Auth）
- [x] MinIO バケット作成
- [ ] Redis インスタンス準備（MVP は DB Queue 運用）

### 1.2 DBスキーマ設計・作成（コアテーブル）
- [x] profiles テーブル（ユーザー拡張）
- [x] email_verifications テーブル（メール認証OTP）
- [x] projects テーブル（動画編集プロジェクト）
- [x] ~~assets テーブル~~ → 00020 で DROP（MinIO 管理に一本化）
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
- [x] ~~transcripts テーブル~~ → 00020 で DROP（MinIO に JSON 保存）
- [x] ~~subtitle_segments テーブル~~ → 00020 で DROP（MinIO に JSON 保存）
- [x] code_artifacts テーブル（Remotion Reactコード/プリセット）
- [x] ~~edit_plans テーブル~~ → 00020 で DROP（クライアント側で管理）

### 1.6 ENUM型定義
- [x] ~~asset_type, asset_status~~ → 00020 で DROP
- [x] job_type, job_status
- [x] code_kind, platform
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
- [x] OpenAPI 仕様書生成（Zod → `openapi/public/v1/openapi.yaml`、`@asteasolutions/zod-to-openapi` + `@redocly/cli split`）

### 3.1 プロジェクト管理
- [x] プロジェクト CRUD API
- [x] ダッシュボード UI（プロジェクト一覧）

### 3.2 アセット管理
- [x] MinIO 署名URL発行 API
- [x] 動画アップロード機能
- [x] アセット登録・一覧 API

### 3.3 ユーザー設定
- [x] Settings ページ（プロフィール、外観、ストレージ、課金）
- [ ] 使用量表示 UI（ページは存在するがバックエンド未接続）

**成果物**: プロジェクト・素材を管理できるダッシュボード

---

## Phase 4: Remotion統合（クライアント）

### 4.1 Remotion セットアップ
- [x] Remotion パッケージ導入（`remotion`, `@remotion/player`）
- [x] 基本 Composition 作成（MainComposition、ワークスペーステンプレートの Composition）

### 4.2 DBスキーマ（編集関連）
- [x] code_artifacts テーブル作成（Phase 1.5で完了）
- [x] ~~edit_plans テーブル作成~~ → 00020 で DROP
- [x] RLS ポリシー設定（Phase 1.5で完了）

### 4.3 プレビュー機能
- [x] 編集画面 UI レイアウト（エディタ全体: サイドバー、パネル、プレビュー、タイムライン、ステータスバー、チャット）
- [x] Remotion Player 統合（PreviewPlayer で Player 使用、userComponent または MainComposition を描画）
- [x] ワークスペースコードのインブラウザバンドル（`workspace-bundler.ts`：Sucrase + カスタムモジュール、buildWorkspace → userComponent、デバウンスビルド・エラー表示）
- [x] 素材読み込み・表示（MainComposition → ClipSequence で mediaMap 経由、MinIO 署名URL想定）

### 4.4 プリセット機能
- [x] テキストプリセット定義（タイトル/キャプション/字幕/クレジット + Google Fonts 17書体）
- [ ] 動画プリセット定義（kind: preset）
- [ ] プリセット適用 UI（テキストパネルUIは実装済み、エディタとの統合は未完了）
- [ ] プリセット切替・即時プレビュー
- [ ] active_preset_artifact_id 管理

### 4.5 編集状態管理
- [x] クライアントサイド タイムライン状態管理（use-timeline-state: クリップ/トラック/選択/Undo-Redo）
- [x] ~~edit_plans の is_active 管理~~ → edit_plans テーブル廃止。workspace-store + IndexedDB で管理
- [ ] config（字幕ON/OFFなど）の状態管理
- [ ] 編集履歴保持（クライアント側Undo/Redoは実装済み、DB保存は未実装）

### 4.6 Workspace コード保存・ロード（MinIO + code_artifacts）
- [x] `POST /api/v1/projects/[projectId]/workspace/save` — files 配列を受け取り MinIO に 1 ファイルごとに PUT、manifest.json 生成、code_artifacts(kind=manual) upsert
- [x] `GET /api/v1/projects/[projectId]/workspace/load` — manifest 取得 → 各ファイルを並列 GET → files 配列を返す
- [x] `readTextFromMinio()` を `(lib)/minio.ts` に追加（NoSuchKey → null、他は throw）
- [x] フロントエンドから save/load API を呼ぶ（workspace-store の hydrate / auto-save フックに統合）
- [x] `POST /api/v1/storage/upload` — メディア用の署名付き PUT URL を発行し、upload 時点で workspace `manifest.json` に `public/...` の storage ref を追記（`get_url` は返さない）
- [x] public media / audio の復元時に metadata を再取得し、duration / resolution / aspect ratio を補完してメディアパネルへ復元
- [x] editor playback の `currentTime` を `requestAnimationFrame` で更新し、timecode / playhead を再生中に追従

**成果物**: クライアントサイドで動画プレビューできる編集画面

---

## Phase 5: Go Backend（制御面）

Go の詳細な実装手順は `docs/implementation/backend-implementation-order.md` を参照。

### 5.1 連携準備（概要）
- [ ] Next.js → Go API の呼び出し経路を確定
- [ ] ジョブAPIのI/O契約を確定（render/plan/codegen）
- [ ] エラーコード運用（`ERR_TRANSIENT_*` / `ERR_PERMANENT_*`）を全層で統一

### 5.2 受け入れ条件（概要）
- [ ] ジョブ作成・状態取得・キャンセル・再試行が UI から操作可能
- [ ] stale lock 回復と DLQ 遷移が監視可能
- [ ] 主要メトリクス/ログがダッシュボードで確認可能

**成果物**: Go 制御面が Next.js / Worker と統合された状態

---

## Phase 6: エクスポート機能

### 6.1 Vast.ai 連携準備
- [ ] Vast.ai API 統合
- [ ] レンダワーカー制御ロジック

### 6.2 Remotion SSR レンダリング
- [ ] レンダワーカー実装
- [ ] MinIO への出力アップロード
- [ ] DB 更新（render_outputs）

### 6.3 リトライ・DLQ
- [ ] 指数バックオフ運用
- [ ] Dead Letter Queue 運用
- [ ] UI からの再試行

**成果物**: 動画エクスポート（mp4生成）機能

---

## Phase 7: Python AI Worker

### 7.1 Python プロジェクト初期化
- [x] Python ワーカー構成（CLI + パイプライン実行基盤）
- [ ] DB polling / キュー受信（Go との契約に準拠）
- [ ] DB 接続（Supabase Postgres）

### 7.2 DBスキーマ（音声認識関連）
- [x] ~~transcripts テーブル作成~~ → 00020 で DROP
- [x] ~~subtitle_segments テーブル作成~~ → 00020 で DROP（MinIO に JSON 保存）
- [ ] scenes テーブル作成（scene_id, asset_id, start_ms, end_ms, confidence, method）
- [ ] speaker_turns テーブル作成（speaker_id, asset_id, start_ms, end_ms, confidence）
- [ ] scene_transcripts テーブル作成（scene × segment 紐付け）
- [x] RLS ポリシー設定（Phase 1.5で完了）

### 7.3 シーン検出
- [x] scenedetect 統合（`video/scenes.py`）
- [ ] scene list 生成（start_ms, end_ms, confidence）※ start/end は実装済み、confidence は未対応
- [ ] scenes.json 保存（現状は `shots.json`）

### 7.4 Whisper 文字起こし
- [x] faster-whisper モデル統合（large-v3）
- [x] 音声抽出（ffmpeg → 16k/mono WAV）
- [x] segments 生成
- [ ] transcript 保存（format: srt/vtt/ass/json）※ 現状は JSON のみ
- [ ] MinIO への SRT ファイルアップロード

### 7.5 アライメント + 話者分離
- [x] whisperx 統合（word/token 単位タイムコード）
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
- [ ] 字幕セグメント JSON を MinIO に保存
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
- [x] LLM チャットコンポーネント（EditorChat: メッセージ表示・入力UI、エディタ右パネルに統合済み）
- [ ] LLM API 接続（現在はスタブ、応答なし）
- [ ] 提案表示・差分適用 UI
- [ ] Undo 機能
- [ ] 採用/却下のフィードバック収集

### 8.3 Claude コーディングエージェント統合
- [ ] Claude API 統合
- [ ] Remotion React コード生成（kind: generated）
- [ ] code_artifacts への保存（files + manifest 方式）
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
- [x] Monaco Editor 統合（`@monaco-editor/react`、code-editor.tsx）
- [x] シンタックスハイライト（TSX 対応）
- [x] 手動編集 → 即時プレビュー反映（workspace-bundler によるライブビルド、500ms デバウンス）

### 10.2 差分表示・適用
- [ ] AI生成コードの差分表示（parent_id 参照）
- [ ] 選択的適用 UI
- [ ] code_artifacts への保存（kind: manual）

### 10.3 バンドル管理
- [x] code_artifacts の files + manifest 保存スキーマ（`object_key_prefix`, `object_key_manifest`）を追加
- [ ] code本体ファイル群の MinIO 保存（`files/`）と `manifest.json` 生成
- [ ] sha256/etag によるバージョン管理

**成果物**: Reactコードを直接編集できるエディタ（編集・ライブプレビューは実装済み）

### Remotion + Monaco Editor 統合（実装順序の記録）
- [x] Step 1: Remotion Player 表示確認
- [x] Step 2: useTimelineState 復活 + MainComposition クリップ描画
- [x] Step 3: テンプレートアップロード削除 + Workspace 基盤
- [x] Step 4: Monaco エディタ統合 + ファイルアップロード
- [x] Step 5: VS Code ライクなワークスペースFS改善
- [x] Step 6: package.json 編集可能化 + CDN モジュール動的ロード（esm.sh）
- [x] Step 7: Preview 下部（timeline 領域・境界・リサイズ帯）を黒固定して accent 色を無効化
- [x] Step 8: Preview の実フレーム外（1920x1080 外）背景を黒マット固定
- [x] Step 9: Workspace Tailwind 独立化に向けた `scopeGlobalCss` テスト拡充と Vitest 実行時の `e2e/**` 除外設定
- [x] Step 10: Workspace Tailwind 独立化 — `@tailwindcss/browser` CDN 統合 + scopeGlobalCss 拡張（`:host` 対応、Tailwind Browser セットアップ/クリーンアップ）
- [x] Step 11: Workspace IndexedDB 永続化 + Tailwind v3 CDN 移行 + tailwind.config.js 編集可能化
- [x] Step 12: Tailwind v3 CDN → v4 `@tailwindcss/browser` 移行（`tailwind.config.js` 廃止、`@theme` ディレクティブ対応、Play CDN 統合）
- [x] Step 13: Workspace autosave のライフサイクル flush 対応（`beforeunload` / `visibilitychange` / Editor アンマウント）
- [x] Step 14: CDN モジュール取得のリトライ（指数バックオフ） + Packages パネルで fetch エラー可視化
- [x] Step 15: `new Function()` 実行ハング対策（短期）としてビルド状態表示 + 緊急停止 UI を追加
- [x] Step 16: `new Function()` 実行ハング対策（中期）として Web Worker 実行 + 10秒タイムアウト強制終了を追加
- [x] Step 17: Workspace テンプレートを Remotion 標準寄り構成へ移行（`src/index.tsx` + `src/Root.tsx` + `src/Composition.tsx`）
- [x] Step 18: 同一 project のマルチタブ競合防止（`localStorage` 占有ロック + 競合時 autosave 停止 + 警告ダイアログ）
- [x] Step 19: Workspace save/load API を editor 側へ接続（hydrate は API 優先ロード、手動保存は `Ctrl/Cmd+S` とヘッダーボタンで実行）
- [x] Step 20: Workspace 差分ビルドキャッシュ（内容ハッシュで未変更モジュールのトランスパイル/CSS処理を再利用）
- [x] Step 21: タイムライン undo/redo 履歴をフルコピーから差分方式へ変更（追加/削除/更新 + 順序差分）
- [x] Step 22: Editor の Object URL リーク対策（import 失敗時/アンマウント時/参照消滅時 revoke）
- [x] Step 23: CDN モジュールキャッシュを LRU 化し、上限 50 エントリで自動 eviction
- [x] Step 24: CDN import のフォールバック導入（esm.sh → jsDelivr → unpkg）
- [x] Step 25: `__scratch__` の扱いを明確化（UI 明示、IndexedDB キーのセッション分離、remote save/load 対象外）
- [x] Step 26: Track.type 廃止 — トラックを汎用コンテナ化（クリップのレンダリングは MediaItem.type + textOverlay で判定、order フィールド必須化）
- [x] Step 27: Timeline → Remotion コード生成の双方向同期（`generateRemotionCode` 純関数 + `useTimelineToCodeSync` フック + 共有 signature ref でループ防止）
- [x] Step 28: クリップタイプ別コンポーネント自動生成（`getUsedClipTypes` + `generateCompositionFile` で Composition.tsx を動的生成、`CLIP_COMPONENT_TEMPLATES` で初回のみコンポーネントファイル作成、DEFAULT_TEMPLATE_FILES から静的 Composition/Components を削除）
- [x] Step 29: メディアインポート時の MinIO 自動アップロード（Blob URL → 署名 PUT URL で MinIO 直接アップロード → プロキシ API 経由で配信、`MediaItem.objectKey` 追加、未認証/ストレージ未設定時は Blob URL フォールバック）
- [x] Step 30: `storage/upload` 時に workspace manifest へ `public/...` の storage ref を即時追記し、load が manifest 非掲載ファイルを見失う問題を解消（`get_url` は廃止）
- [x] Step 31: workspace 復元メディアの metadata 再取得を追加し、メディアパネルで duration 0 として復元される問題を修正
- [x] Step 32: `useEditorPlayback` に `requestAnimationFrame` ベースの再生時計を追加し、timeline の timecode / playhead を実時間で更新
- [x] Step 33: Workspace リモート自動保存（視覚的変更時の Auto Save）— workspace store の dirty 検知 + 2秒デバウンスで `saveWorkspaceToServer` を自動トリガー、scratch プロジェクトはスキップ、ヘッダーに保存ステータスインジケーター追加

---

## Phase 11: LP・その他ページ

### 11.1 ランディングページ
- [x] Landing ページ（`/landing`）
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
    │   └─ code_artifacts テーブル（完了）
    │   └─ Remotion Player・インブラウザバンドル・ライブプレビュー（完了）
    │   └─ Monaco・即時プレビュー反映（完了）
    ↓
Phase 5 (Go 制御面) ※詳細は docs/implementation/backend-implementation-order.md
    │   └─ render_jobs, render_outputs テーブル（完了）
    ↓
Phase 6 (エクスポート)
    ↓
Phase 7 (Python Worker)
    │   └─ 音声認識結果は MinIO に JSON 保存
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
| ~~assets~~ | 1.2 | ❌ 00020 で DROP |
| render_jobs | 1.3 | ✅ 完了 |
| render_outputs | 1.3 | ✅ 完了 |
| preference_profiles | 1.4 | ✅ 完了 |
| usage_events | 1.4 | ✅ 完了 |
| audit_logs | 1.4 | ✅ 完了 |
| ~~transcripts~~ | 1.5 | ❌ 00020 で DROP |
| ~~subtitle_segments~~ | 1.5 | ❌ 00020 で DROP |
| code_artifacts | 1.5 | ✅ 完了 |
| ~~edit_plans~~ | 1.5 | ❌ 00020 で DROP |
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
