# VODAI 実装順序ガイド

design.md に基づく推奨実装順序。依存関係を考慮し、段階的に機能を構築する。

---

## Phase 1: 基盤インフラ

### 1.1 外部サービスセットアップ
- [x] Supabase プロジェクト作成（DB + Auth）
- [x] MinIO バケット作成
- [x] Redis インスタンス準備


### 1.2 DBスキーマ設計・作成
- [x] User テーブル
- [x] Project テーブル
- [x] Asset テーブル
- [x] RLS ポリシー設定

**成果物**: 接続可能なDB、ストレージ、キュー基盤

---

## Phase 2: 認証・ユーザー管理

### 2.1 Next.js プロジェクト初期化
- [x] Next.js + TypeScript + TailwindCSS + shadcn/ui セットアップ
- [ ] Supabase SDK 統合

### 2.2 認証機能
- [ ] SignUp / SignIn ページ
- [ ] Password Reset
- [ ] Google OAuth / GitHub OAuth
- [ ] 認証ミドルウェア

**成果物**: ログイン可能なWebアプリ基盤

---

## Phase 3: コアCRUD（Next.js Backend）

### 3.1 プロジェクト管理
- [ ] プロジェクト CRUD API
- [ ] ダッシュボード UI（プロジェクト一覧）

### 3.2 アセット管理
- [ ] MinIO 署名URL発行 API
- [ ] 動画アップロード機能
- [ ] アセット登録・一覧 API

### 3.3 ユーザー設定
- [ ] Settings ページ（言語、アカウント情報）
- [ ] 使用量表示 UI

**成果物**: プロジェクト・素材を管理できるダッシュボード

---

## Phase 4: Remotion統合（クライアント）

### 4.1 Remotion セットアップ
- [ ] Remotion パッケージ導入
- [ ] 基本 Composition 作成

### 4.2 プレビュー機能
- [ ] 編集画面 UI レイアウト
- [ ] Remotion Player 統合
- [ ] 素材読み込み・表示

### 4.3 プリセット機能
- [ ] プリセット定義（テンプレート構造）
- [ ] プリセット適用 UI
- [ ] プリセット切替・即時プレビュー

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

### 5.2 ジョブ管理システム
- [x] RenderJob テーブル作成
- [ ] 状態遷移管理（queued → running → done）
- [ ] Redis Queue 投入・取得

### 5.3 ジョブ API
- [ ] ジョブ作成エンドポイント
- [ ] ジョブ状態確認エンドポイント
- [ ] キャンセル機能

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

### 7.2 Whisper 文字起こし
- [ ] Whisper モデル統合
- [ ] 音声抽出 → 文字起こし処理
- [ ] Transcript / SubtitleSegments 保存

### 7.3 字幕機能
- [ ] セグメント化ロジック
- [ ] 字幕プリセット連携

**成果物**: 自動文字起こし・字幕生成機能

---

## Phase 8: LLM対話機能

### 8.1 対話基盤（Python）
- [ ] LLM API 統合（GPT/Claude）
- [ ] 会話状態管理
- [ ] 意図抽出ロジック

### 8.2 チャット UI
- [ ] LLM チャットコンポーネント
- [ ] 提案表示・差分適用 UI
- [ ] Undo 機能

### 8.3 Claude コーディングエージェント統合
- [ ] Claude API 統合
- [ ] Remotion React コード生成
- [ ] テンプレート API 規約定義
- [ ] 静的検査（禁止API、安全境界）

**成果物**: 対話でReactコードを生成・適用できる編集機能

---

## Phase 9: 嗜好メモリ機能

### 9.1 PreferenceProfile
- [x] プロファイルテーブル設計
- [ ] 保存項目実装（字幕、テンポ、演出、画面）

### 9.2 学習ロジック
- [ ] 会話からの明示指示抽出
- [ ] 採用/却下ログからの学習
- [ ] 手動編集傾向の分析

### 9.3 プロンプト注入
- [ ] プロファイルのプロンプト化
- [ ] 提案品質の改善検証

**成果物**: ユーザー嗜好に最適化される提案機能

---

## Phase 10: コードエディタ

### 10.1 エディタ統合
- [ ] Monaco Editor 等の統合
- [ ] シンタックスハイライト
- [ ] 手動編集 → 即時プレビュー反映

### 10.2 差分表示・適用
- [ ] AI生成コードの差分表示
- [ ] 選択的適用 UI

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
- [ ] ジョブ監視（queue深さ、失敗率）
- [ ] レンダ監視（平均時間、成功率）
- [ ] LLM監視（トークン使用量、コスト）

### 12.2 レート制限
- [ ] LLM API 制限
- [ ] エクスポート API 制限

### 12.3 セキュリティ
- [ ] 監査ログ実装
- [ ] 2FA 対応

**成果物**: 本番運用可能なシステム

---

## 依存関係サマリ

```
Phase 1 (インフラ)
    ↓
Phase 2 (認証)
    ↓
Phase 3 (CRUD) ←──────────────────┐
    ↓                              │
Phase 4 (Remotion) ───→ Phase 10 (エディタ)
    ↓
Phase 5 (Go Backend)
    ↓
Phase 6 (エクスポート)
    ↓
Phase 7 (Python Worker)
    ↓
Phase 8 (LLM対話) ───→ Phase 9 (嗜好メモリ)
    ↓
Phase 11 (LP) ← 並行可能
    ↓
Phase 12 (運用)
```

---

## 推奨マイルストーン

| マイルストーン | 完了Phase | 確認可能な機能 |
|--------------|----------|--------------|
| MVP α | Phase 4 | 素材アップロード + プレビュー |
| MVP β | Phase 6 | エクスポート可能 |
| MVP γ | Phase 8 | AI対話で編集可能 |
| v1.0 | Phase 10 | 全機能統合 |
| Production | Phase 12 | 本番運用開始 |
