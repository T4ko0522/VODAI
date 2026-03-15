# AGENTS.md

このファイルは `docs/architecture.md` と `docs/patterns.md` を統合した、
VODAI リポジトリ向けの実装ガイドです。
詳細仕様は `docs/` 配下の設計書を正本とし、本書は実装時の判断基準として使います。

## 1. システム全体像

- VODAI は、対話で動画編集を行う Web アプリ。
- 中核は Remotion + React コード編集。
- 制御面は Next.js API と Go Backend、AI 処理は Python Worker。
- 永続化は Supabase Postgres、素材保存は MinIO、ジョブ制御は DB キュー（将来 Redis 併用可）。

## 2. リポジトリ責務分離

- `frontend/`: Next.js（UI + `/api/v1` CRUD/API + Editor UI）
- `backend/`: Go（ジョブ制御ハブ想定。現状は最小構成）
- `worker/`: Python（Whisper/シーン検出など解析パイプライン）
- `supabase/`: DB マイグレーション・設定
- `docs/`: 設計と実装方針の一次情報

## 3. コンポーネント責務

### Frontend / Next.js

- App Router ベースで UI と BFF API（`/api/v1`）を提供。
- 認証（Supabase Auth）、プロジェクト CRUD、素材アップロード、編集 UI を担当。
- エディタ実装は `frontend/src/features/editor/` に集約。

### Go Backend

- render/plan/codegen のジョブ制御面を担当。
- ジョブ状態遷移、リトライ、DLQ、stale lock 回復を担う。
- 実装詳細は `docs/backend-design.md` を優先。

### Python Worker

- 文字起こし、シーン検出、イベント生成など AI パイプラインを担当。
- CLI エントリは `worker/src/cli.py`、実行中心は `worker/src/pipeline/runner.py`。
- 将来的に Go 管理ジョブを consume して非同期実行。

### Data Plane

- Supabase Postgres:
  - ドメイン: `projects`, `assets`, `edit_plans`, `code_artifacts`
  - ジョブ: `render_jobs`, `render_outputs`
  - AI/分析: `transcripts`, `subtitle_segments`,
    `preference_profiles`, `usage_events`, `audit_logs`
- MinIO:
  - 入力素材、生成動画、中間成果物、コードバンドル保存

## 4. 主要フロー

### 編集フロー

1. Frontend でプロジェクト・素材を管理
2. エディタ UI でタイムラインと設定を編集
3. API 経由で DB/MinIO を更新

### AI フロー

1. Worker が入力動画を処理（抽出/ASR/シーン検出）
2. 結果を `transcripts` / `subtitle_segments` へ反映
3. 将来は plan/codegen ジョブで React 編集コードを提案・保存

### レンダーフロー

1. Next.js が Go にジョブ投入
2. Go がジョブ管理と実行制御
3. Render Worker（Vast.ai 想定）が Remotion SSR 実行
4. MinIO 保存 + `render_outputs` 更新

## 5. Frontend/API 実装パターン

- API ルートは `frontend/src/app/api/v1/**/route.ts` に配置。
- 入力/出力バリデーションは API 配下の `schema.ts` + `zod` を原則化。
- 共通処理は `frontend/src/app/api/v1/(lib)/` に集約（`auth`, `apiLogger`, `prisma`, `minio`）。
- エラーは `frontend/src/app/api/v1/(schema)/ErrorResponseSchema.ts` の `ErrResp` を利用。
- レスポンスは `apiLogger(request).AppResponse(...)` で返す。
- 認証は `Authorization: Bearer` 優先、なければ Cookie フォールバック。
- 認証必須 API では `verifyBearer` と統一エラー整形を必須化。

## 6. Editor 実装パターン

- `frontend/src/features/editor/` の責務分割を維持:
  - `components`, `hooks`, `stores`, `utils`, `remotion`
- 状態管理は `stores/workspace-store.ts` と `hooks/use-timeline-state.ts` 系を中心に拡張。
- Remotion 連携は `remotion/` と `utils/remotion-timeline-parser.ts` を起点に変更。

## 7. Worker 実装パターン

- パイプライン順序は固定:
  - `extract -> transcript -> shots -> silence -> events -> pattern`
- 成果物は `runs/<run_id>/` 配下に出力:
  - `meta.json`, `transcript.json`, `shots.json`,
    `silence.json`, `events.json`, `pattern.json`
- 失敗時は `logs/error.log` に推定原因とトレースを出力。

## 8. データ/ジョブ管理パターン

- DB（Postgres/Supabase）を source of truth として扱う。
- ジョブ状態遷移は `queued -> running -> uploading -> done` を基本線に、
  `failed/cancelled/dlq` を明示的に扱う。
- CRUD は Next.js API 側、重い非同期処理と制御は Go/Python 側へ分離する。

## 9. エージェント編集ルール

- 変更は最小差分で行い、既存命名・配置規約に合わせる。
- 新規 API は `route.ts` と `schema.ts` をセットで追加する。
- 仕様変更時は先に `docs/` の設計書を確認し、実装とドキュメント整合を取る。
- 仕様変更・実装変更を行った場合は、対応する `docs/` を同一タスク内で必ず更新すること。
- `docs/` 配下の記述が実装と大きく乖離していることを検知した場合は、作業完了前に必ず警告として明示すること。
- ジョブ状態遷移、パイプライン順序、出力フォーマットは破壊的変更を避ける。
- 機能実装・機能変更を行った場合は、`frontend` で `vitest` によるユニットテストを作成・実行し、`pnpm build` の成功を確認してから完了とする。
- `frontend` で以下コマンドを実行する際は、常に昇格実行（sandbox外）を使うこと:
  - `pnpm vitest`
  - `pnpm build`
  - `pnpm lint`
  - `pnpm tsc`
- タスクが完成したら `docs/go-implementation-order.md` の該当項目を完了済みとしてマークすること。
- `docs/go-implementation-order.md` に未記載の作業を実施した場合は、同ファイルへ実施内容を必ず反映すること。

## 10. 実装ステータス（2026-02-21時点）

- 完了寄り:
  - Next.js 認証と基本 CRUD
  - DB コアテーブル群
  - Worker ローカル実行パイプライン
  - エディタ UI 骨格
- 未完了:
  - Go Backend 本実装
  - Next.js <-> Go <-> Worker のジョブ統合
  - 本番レンダーパイプライン（Vast.ai）
  - LLM 対話本体と codegen 自動化

## 11. 正本ドキュメント

- `docs/product-design.md`
- `docs/backend-design.md`
- `docs/database-design.md`
- `docs/implementation-order.md`
- `docs/architecture.md`
- `docs/patterns.md`
