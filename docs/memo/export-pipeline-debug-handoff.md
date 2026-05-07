# Export パイプライン修復セッション 引継ぎメモ

作成日: 2026-04-21

## 目的

Export（mp4 レンダリング）が動かなかったのを、エンドツーエンドで通すまで修復する作業の状況記録。

## 現在の状態

- `master` ブランチで backend 変更を 7 コミット + `CLAUDE.md` 新規作成 1 コミット済み（未 push）
- `worker/` には別件の未コミット変更あり（今回の対象外）
- 最後にユーザー環境でテスト済みのエラー: `FFmpeg quit with code 245 while piping frame 48`
- その対策として sandbox に `ShmSize: 1GiB` と `PidsLimit: 1024` を投入済み。ユーザー側で再起動＆再テストは **未実施**

## 解決済みの根本原因（時系列）

1. **Go の `Job` 構造体に JSON タグ無し** → `job.user_id` が `undefined` で status API が 404
2. **`cmd/renderworker` が起動されていない** → `dev.ps1` に追加
3. **sandbox image 未ビルド** → Dockerfile の UID 衝突修正 +  `ensure-browser.ts` を Dockerfile で実行して Chrome Headless Shell を焼き込み
4. **Tailwind v4 解決不可** → `@remotion/tailwind-v4` + `webpackOverride`（`enableTailwind` + `resolve.modules` に `/app/node_modules` + `cache: false`）
5. **CHECK 制約違反** (`render_jobs_finished_check`) → `PickRenderJob` UPDATE で `finished_at=NULL, error=NULL, error_code=NULL`
6. **Chrome Headless Shell 自動 DL 失敗（read-only rootfs）** → ビルド時に `ensureBrowser()` を実行
7. **presigned URL が `localhost:9000`** → sandbox 用 MinIO クライアントを別 endpoint（`vodai-minio:9000`）で作成、compose.yml で MinIO を `vodai-sandbox` network に所属させ、`Region: "us-east-1"` 明示で GetBucketLocation probe を抑止
8. **EPIPE 例外** → `unhandledRejection` で EPIPE のみ握りつぶし、Remotion `logLevel: "error"`

## 未解決／次にやるべきこと（優先順）

1. `just be-dev` 再起動 → エクスポート再実行で `ShmSize`/`PidsLimit` の効果確認
2. まだ FFmpeg 245 が出る場合、`LOG_LEVEL=debug` で `[renderworker] DBG sandbox raw output` の生 stderr を取得（`errors.go` で切り詰めを 500→2000 文字に緩和済み）
3. 別件（優先度低）: `PickRenderJob` は `attempt` をインクリメントしていないので失敗が続いても `max_attempts` で止まらない

## 手動再現コマンド（デバッグ時に有効）

```bash
MSYS_NO_PATHCONV=1 docker run --rm \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,size=2g \
  --shm-size=1g \
  --security-opt no-new-privileges --cap-drop ALL \
  --network vodai-sandbox --user 1000:1000 \
  -v "C:/Users/takow/AppData/Local/Temp/sandbox-test/input:/input:ro" \
  -v "C:/Users/takow/AppData/Local/Temp/sandbox-test/output:/output" \
  vodai-render-sandbox:latest
```

`C:/Users/takow/AppData/Local/Temp/sandbox-test/` はテスト用ディレクトリ。permission で消せなかったのでユーザー側で削除依頼済み。

## 主要な変更ファイル

### Backend Go
- `backend/internal/domain/job/model.go` — JSON snake_case タグ
- `backend/internal/infra/db/postgres/render_repository.go` — `PickRenderJob` で `finished_at` クリア
- `backend/internal/config/renderworker.go` — `MinIOSandboxEndpoint` 追加、`SandboxPidsLimit` デフォルト 1024
- `backend/cmd/renderworker/main.go` — sandbox 用 MinIO クライアント、Region 明示、Debug ログ
- `backend/internal/renderworker/sandbox.go` — `ShmSize: 1GiB`
- `backend/internal/renderworker/errors.go` — stderr 切り詰め 2000 文字
- `backend/internal/observability/logger/logger.go` — `lmittmann/tint` でカラー化
- `backend/scripts/dev.ps1` — `renderworker` 起動、ANSI prefix 色分け

### Sandbox image
- `backend/sandbox/Dockerfile` — UID 衝突解消、`ensureBrowser` ビルド時実行
- `backend/sandbox/render-entrypoint.ts` — `webpackOverride`（`enableTailwind` + cache off + resolve.modules）、`unhandledRejection` EPIPE 握りつぶし、`logLevel: "error"`
- `backend/sandbox/ensure-browser.ts`（新規）
- `backend/sandbox/package.json` — `@remotion/tailwind-v4`、`tailwindcss ^4.0.0` 追加

### インフラ
- `docker/infra/compose.yml` — MinIO を `vodai-sandbox` network にも所属
- Docker network `vodai-sandbox`（外部作成、`docker network create vodai-sandbox`）
- Docker image `vodai-render-sandbox:latest` ビルド済み

### ルール
- `/CLAUDE.md`（新規）— コミット分割方針

## 方針メモ

- 今後は巻き戻し＆段階再適用でのコミット分割をしない（`/CLAUDE.md` に記載）
- コミットメッセージは Conventional Commits + gitmoji（自動付与フックあり、手動で絵文字付けない）
