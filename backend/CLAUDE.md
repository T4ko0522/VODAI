# Backend (Go) Rules

このディレクトリは Go バックエンドです。
ジョブ制御・状態遷移・パフォーマンスが求められる処理を担当します。

## 適用ルール
以下のファイルを参照してください（ルートからの相対パス）:

- `../.cursor/rules/premise.mdc` - プロジェクト概要
- `../.cursor/rules/coding.mdc` - 共通コーディング規約
- `../.cursor/rules/backend/go-backend.mdc` - Go 固有ルール

## このディレクトリの責務
- ジョブ制御・状態遷移（queued → running → completed）
- リトライ・優先度・DLQ 等の制御
- 複数テーブルを跨ぐトランザクション
- パフォーマンスが求められる処理

## このディレクトリでやらないこと
- UI 描画（→ frontend）
- LLM / Whisper 処理（→ worker）
- 単純な CRUD（→ frontend API Routes）
