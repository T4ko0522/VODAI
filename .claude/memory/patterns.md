# VODAI Patterns Memory

## リポジトリ責務
- `frontend/`: Next.js（UI + `/api/v1`）
- `backend/`: Go（ジョブ制御）
- `worker/`: Python（AI パイプライン）
- `supabase/`: DB マイグレーション
- `docs/`: 設計書

## Frontend / API パターン
- API は `frontend/src/app/api/v1/**/route.ts`。
- バリデーションは API 配下 `schema.ts` + `zod`。
- 共通処理は `frontend/src/app/api/v1/(lib)/` に集約。
- エラーは `ErrResp`（`(schema)/ErrorResponseSchema.ts`）を使用。
- レスポンスは `apiLogger(request).AppResponse(...)` に統一。
- 認証は `Authorization: Bearer` 優先、未指定時 Cookie フォールバック。
- 認証必須 API は `verifyBearer` + 統一エラー整形を必須化。

## Frontend / Editor パターン
- 編集機能は `frontend/src/features/editor/` に集約。
- 責務分割: `components` / `hooks` / `stores` / `utils` / `remotion`。
- 状態管理拡張の起点:
  - `stores/workspace-store.ts`
  - `hooks/use-timeline-state.ts`
- Remotion 連携変更の起点:
  - `remotion/`
  - `utils/remotion-timeline-parser.ts`

## Worker パターン
- CLI: `worker/src/cli.py`
- 実行中心: `worker/src/pipeline/runner.py`
- フェーズ順序は固定:
  - `extract -> transcript -> shots -> silence -> events -> pattern`
- 出力先: `runs/<run_id>/`
  - `meta.json`, `transcript.json`, `shots.json`, `silence.json`, `events.json`, `pattern.json`
- 失敗時は `logs/error.log` に原因推定とトレースを記録。

## データ/ジョブ管理パターン
- Postgres/Supabase を source of truth とする。
- 状態遷移基本線:
  - `queued -> running -> uploading -> done`
  - 例外系: `failed` / `cancelled` / `dlq`
- 責務分離:
  - CRUD は Next.js API
  - 重い非同期処理と制御は Go/Python

## エージェント編集ルール
- 最小差分で変更し、既存命名/配置を維持。
- 新規 API は `route.ts` と `schema.ts` をセットで追加。
- 仕様変更時は `docs/` を先に確認し、実装と整合を取る。
- ジョブ状態遷移、パイプライン順序、出力フォーマットの破壊的変更は避ける。
- タスク完了時は `docs/go-implementation-order.md` の完了マークを更新。
- 未記載作業をした場合は `docs/go-implementation-order.md` に追記する。
