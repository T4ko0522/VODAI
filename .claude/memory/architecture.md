# VODAI Architecture Memory

## 目的
- VODAI の全体像を素早く参照するための要約メモ。
- 詳細仕様は `docs/product-design.md` / `docs/backend-design.md` / `docs/database-design.md` を優先。

## システム全体
- 対話型の動画編集 Web アプリ。
- 中核: Remotion + React コード編集。
- 制御面: Next.js API + Go Backend。
- AI 処理: Python Worker。
- 永続化: Supabase Postgres、素材保存: MinIO、ジョブ制御: DB キュー（将来 Redis 併用可）。

## コンポーネント責務
- `frontend/`
  - App Router UI + `/api/v1` BFF
  - 認証、CRUD、アップロード、編集 UI
  - Editor 実装は `frontend/src/features/editor`
- `backend/`
  - render/plan/codegen のジョブ制御
  - 状態遷移、リトライ、DLQ、stale lock 回復
- `worker/`
  - ASR、シーン検出、イベント生成など AI パイプライン
  - 将来は Go 管理ジョブを非同期 consume
- Data Plane
  - Postgres: ドメイン/ジョブ/AI/分析データ
  - MinIO: 入力素材・生成物・中間成果物

## 主要フロー
- 編集
  1. Frontend でプロジェクト/素材管理
  2. Editor UI でタイムライン編集
  3. API 経由で DB/MinIO 更新
- AI
  1. Worker で動画処理（抽出/ASR/シーン）
  2. `transcripts` / `subtitle_segments` へ反映
  3. 将来 plan/codegen で React コード提案・保存
- レンダー
  1. Next.js が Go にジョブ投入
  2. Go が実行制御
  3. Render Worker が Remotion SSR
  4. MinIO 保存 + `render_outputs` 更新

## 実装ステータス（2026-02-21）
- 進捗あり
  - Next.js 認証・基本 CRUD
  - DB コアテーブル
  - Worker ローカル実行パイプライン
  - Editor UI 骨格
- 未完了
  - Go Backend 本体
  - Next.js <-> Go <-> Worker 連携
  - 本番レンダー運用
  - LLM 対話本体 + codegen 自動化

## 正本ドキュメント
- `docs/product-design.md`
- `docs/backend-design.md`
- `docs/database-design.md`
- `docs/implementation-order.md`
