# VODAI Architecture Memory

## 目的
- VODAI の全体像を素早く参照するための要約メモ。
- 詳細仕様は `docs/design/` 配下の設計書を優先。

## システム全体
- **使うほどに自分専用の編集者へ育つ**動画編集 Web アプリ（個人プロジェクト）。
- 中核: Remotion + React。ユーザーはコードを直接触らない（LLM 経由で編集）。
- 制御面: Next.js API + Go Backend。
- AI 処理: Python Worker。
- 永続化: Supabase Postgres、素材保存: MinIO、ジョブ制御: DB キュー（将来 Redis 併用可）。

## コンポーネント責務
- `frontend/`
  - App Router UI + `/api/v1` BFF
  - 認証、CRUD、アップロード、編集 UI
  - Editor 実装は `frontend/src/features/editor/`（ドメイン駆動: layout/timeline/preview/workspace/panels/project）
- `backend/`
  - render/plan/codegen のジョブ制御
  - 状態遷移、リトライ、DLQ、stale lock 回復
- `worker/`
  - ASR + 話者分離（Voxtral）
  - 感情検出（wav2vec2 → 日本語 FT）
  - シーン検出（scenedetect）
  - LLM 対話（意図理解・嗜好更新）
- Data Plane
  - Postgres: ドメイン/ジョブ/チャット/嗜好/監査データ
  - MinIO: 素材・生成物・分析結果 JSON・コードバンドル

## 主要フロー
- 編集
  1. Frontend でプロジェクト/素材管理
  2. LLM チャットで編集指示 → AI がコード生成
  3. ユーザーが承認 → 即時プレビュー → エクスポート
- AI 分析
  1. Worker で動画処理（Voxtral ASR / 感情検出 / シーン検出）
  2. 結果を MinIO に JSON 保存
- レンダー
  1. Next.js が Go にジョブ投入
  2. Go が実行制御
  3. Render Worker が Remotion SSR
  4. MinIO 保存 + `render_outputs` 更新

## 実装ステータス（2026-03-20）
- 完了:
  - Next.js 認証・基本 CRUD・全 API ルート
  - DB コアテーブル（21 マイグレーション）
  - Worker ローカル実行パイプライン
  - エディタ UI（Monaco + Remotion Player + タイムライン + Workspace 保存/ロード）
  - Go Backend 骨格（ジョブ API + 状態遷移 + Reconciler + Next.js ブリッジ）
- 未完了:
  - Go Backend の入力検証・可観測性・テスト強化
  - エクスポート（Vast.ai）
  - Worker 統合（Voxtral / 感情検出）
  - LLM チャット（Gemini 2.0 Flash Lite / CodeLlama）
  - 嗜好メモリ

## 正本ドキュメント
- `docs/design/product-design.md` — プロダクト設計
- `docs/design/go-lang-backend.md` — Go Backend 設計方針
- `docs/design/chat-design.md` — チャット・AI パイプライン設計
- `docs/implementation/implementation-order.md` — 全体実装順序
- `docs/implementation/go-lang-backend-implementation-order.md` — Go 実装手順
