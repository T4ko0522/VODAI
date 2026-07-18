# レンダリングサンドボックス設計 (ビルド実行基盤)

ユーザー提出 (LLM 生成) の Remotion React コードをサーバサイドでレンダリングするための
実行基盤の設計。旧 `docs/todos/output.md` (使い捨てサンドボックス + 内部ミラー + 安全キャッシュの
軽量設計書) を、実装の実態に合わせて正式化したもの。上位設計は
[product-design.md](./product-design.md) のエクスポート経路 / RenderJob 状態遷移。

## 0. 目的と脅威モデル

- 提出コードは任意の React/JS を含み得る前提で、**脱出・漏えい・DoS の被害を局所化**する
- **同一入力 → 同一出力**の再現性を確保する (レベルA: bit-for-bit 一致を目標)
- 誰が・いつ・何を・どの環境でビルドしたかを**監査可能**にする
- 秘密情報を置かなくても、内部構成 (パス・URL・ホスト名) がログや成果物から漏れ得ることを想定する

## 1. 実行方式 (旧設計からの最重要な差分)

旧設計書はユーザーの `pnpm-lock.yaml` を都度 `pnpm install` する汎用 Node ビルドを想定していたが、
実装は**依存をサンドボックスイメージへビルド時に焼き込む**方式を採る:

- 依存は `backend/sandbox/pnpm-lock.yaml` を基に、イメージビルド時に
  `pnpm install --frozen-lockfile --prod` で固定 (`backend/sandbox/Dockerfile`)。
  pnpm バージョンは corepack で固定
- ユーザー提出物は Remotion React **ソースのみ** (MinIO 上の workspace manifest から
  `/input` に復元)。実行時の依存解決・ネットワーク越しの取得は発生しない
- レンダリングは `backend/sandbox/render-entrypoint.ts` が `@remotion/bundler` /
  `@remotion/renderer` のプログラマティック API で実行 (webpack バンドル →
  `renderMedia`)。依存解決は `resolve.modules` でイメージ内 `/app/node_modules` に固定

この方式は「実行時に任意依存をインストールさせない」ため、旧設計の
**MVP-2 (lockfile 必須 + 内部 npm ミラー + integrity 検証) は対象外**となる
(lockfile 固定・frozen-lockfile・供給元固定はイメージビルド時に満たされる)。
ユーザーに任意 npm 依存を許すかはプロダクト判断であり、許す場合に内部ミラー
(verdaccio 等) と integrity 検証を導入する (§8 保留)。

## 2. アーキテクチャ

```
frontend → Go API (render_jobs 作成)
             ↓ Postgres (queued)
        renderworker (backend/cmd/renderworker)
             ├─ PickRenderJob (FOR UPDATE SKIP LOCKED / ユーザー単位同時実行制限)
             ├─ ReconstructWorkspace (MinIO manifest → /input)
             ├─ RewriteMediaToSignedURLs (presigned URL 化)
             ├─ RunSandbox (使い捨て Docker コンテナ)
             ├─ InspectArtifact (/output 全走査検査 + sha256)
             ├─ MinIO アップロード → render_outputs 挿入
             └─ 監査ログ (audit_logs) → MarkDone / MarkFailed / MarkDLQ
```

- 実装: `backend/internal/renderworker/` (processor.go / sandbox.go / inspect.go /
  errors.go / audit.go)。DB アクセスは `repository.go` の interface 境界を経由し、
  SQL は `internal/infra/db/postgres/render_repository.go` に閉じる

## 3. サンドボックス (使い捨て + ハードニング)

1 ジョブ = 1 コンテナ。終了後に必ず破棄する (`sandbox.go`)。

| 項目 | 実装 |
|------|------|
| rootfs | `ReadonlyRootfs: true` |
| 権限 | 非 root (`User: 1000:1000`)、`CapDrop: ALL`、`no-new-privileges` |
| 書き込み領域 | tmpfs と `/output` のみ |
| リソース | Memory / CPU / Pids 制限、実行タイムアウト (超過で ContainerKill) |
| キャンセル | `cancel_requested` をポーリングして KILL |
| ネットワーク | `vodai-sandbox` (compose の `internal: true`) — 外部到達不可、MinIO のみ許可 |
| 環境固定 | `TZ=UTC` / `LANG=C.UTF-8` / `LC_ALL=C.UTF-8` / `SOURCE_DATE_EPOCH=0` (再現性レベルA のため固定値) |

- seccomp は Docker デフォルトプロファイルを適用 (カスタムプロファイル / gVisor / Kata は
  運用環境が定まってから — §8 保留)

## 4. ジョブ制御

- 状態機械: queued → running → uploading → done / failed / dlq / cancelled
  (`internal/domain/job/status.go`、遷移は `ValidateTransition` で検証)
- 取得: `FOR UPDATE SKIP LOCKED` + attempt を進めない 2 フェーズ実装
- リトライ / DLQ: エラーを恒久 (`ERR_PERMANENT_*` → DLQ) / 一時 (バックオフ再実行) に分類
  (`errors.go` の `ClassifyContainerError`、OOM = exit 137 判定)
- stale lock: heartbeat + `ResolveStaleJob` で回収
- **ユーザー単位の同時実行制御**: PickRenderJob が同一 user の running/uploading 数
  ≥ `SANDBOX_MAX_RUNNING_PER_USER` (既定 2) のジョブを候補から除外する

## 5. 再現性

- 依存・ツールチェーン・ブラウザ (Chrome Headless Shell)・フォントはイメージに焼き込み固定
- サンドボックスイメージは `SANDBOX_IMAGE` に **digest 形式 (`repo@sha256:...`) を指定可能**
  (本番はタグでなく digest 固定を推奨)
- 実行環境変数は §3 の通り固定。`SOURCE_DATE_EPOCH=0` はジョブ時刻に依存させず
  bit-for-bit 一致を守るための固定値

## 6. 成果物の取り出しと検査

- 出力経路は `/output` に固定。期待成果物は `output.mp4`
- `InspectArtifact` (`inspect.go`) が出力ディレクトリを**全走査**して検査:
  - 期待ファイル名のパストラバーサル (`..` / 絶対パス / 区切り文字) 拒否
  - symlink / hardlink (Nlink>1) / 非 regular ファイル (FIFO 等) / サブディレクトリ /
    想定外ファイルの拒否
  - ファイル数上限・1 ファイルサイズ上限・合計サイズ上限
- 合格した成果物のみ **sha256 を算出**して MinIO (`renders/{userId}/{projectId}/{jobId}/output.mp4`)
  へアップロードし、`render_outputs.sha256` に記録 (migration 00033)
- 署名 (KMS/HSM) は鍵管理基盤が未決のため保留 (§8)。integrity hash までを実施

## 7. ログ・監査

- **ユーザー返却ログ**: `SanitizeLogForUser` で path / URL / token / secret 様文字列を
  マスクした上で返却。失敗理由はカテゴリ (`ERR_TIMEOUT` / `ERR_PERMANENT_*` / OOM 等)
- **内部監査ログ**: done / failed / dlq の終端遷移で `audit_logs` に記録
  (`audit.go`、`policy_version = v1`):
  - `job_id` / `user_id` / `project_id`
  - `input_hash` — `render_jobs.input` (jsonb) 生バイト列の sha256。JSON パース失敗で
    DLQ になる経路でも必ず算出できる。パース成功時は `artifact_manifest_key` も併記
  - builder image (設定値) / リソース上限 / 終了理由カテゴリ
- 使用量: render 完了時に usage_events (`metering.TypeRenderSeconds`)

## 8. 保留事項 (設計判断待ち)

| 項目 | 保留理由 |
|------|----------|
| ユーザー任意依存 + 内部 npm ミラー (旧 MVP-2) | 任意依存を許すかがプロダクト未決。現行のイメージ焼き込み方式の方が攻撃面が小さい |
| 成果物署名 / KMS / 鍵ローテーション | 鍵管理基盤が未決。integrity (sha256) までを実施済み |
| ウォームプール / CAS 共有キャッシュ (旧 MVP-5) | 単一ポーラーの現状で性能課題が未顕在。ブラウザ・依存はイメージ焼き込みでウォーム済み |
| seccomp カスタムプロファイル / gVisor / Kata | 運用環境 (compose → 本番基盤) が定まってから二重防御として導入 |
| 異常頻発ユーザーの自動隔離 / 返却ログの message_template_id 化 | レート制限・エラー率の運用データが溜まってから |
| cancelled 遷移の監査ログ | 終端 3 遷移 (done/failed/dlq) を先行。必要になれば MarkCancelled へ追加 |

## 9. 検証

- `just backend-lint` (golangci-lint) / `just backend-test` (go test ./...)
- inspect / audit はテーブル駆動の単体テスト (hardlink / FIFO は実ファイルで検証)。
  PickRenderJob の SQL は DB 統合テスト基盤が無いため未自動化 (§8 に準ずる既知の穴)
