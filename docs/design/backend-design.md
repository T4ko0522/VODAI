# Go Backend 設計書（VODAI / Core）

## 1. 位置づけとスコープ

### 1.1 Go の責務（確定）

* **ジョブ管理（状態遷移・ロック・リトライ・キャンセル・復旧）**
* **エクスポート（Remotion SSR）**の実行制御（Vast.ai 連携含む）
* **AIパイプライン制御**のハブ（ただし *重い推論そのもの* は Python 側）
* DB はアプリDBへアクセス可（ただし UI CRUD は Next.js に寄せる方針を維持）

### 1.2 非スコープ（初期）

* ユーザー向け CRUD（projects/assets/edit_plans 等）を Go で提供しない
  → Next.js が担当
* Whisper / diarization / scenedetect の実行本体（Python が担当）

---

## 2. コンポーネント構成（プロセス）

> `docs/implementation/implementation-order.md` の Phase5/6 を「運用しやすい単位」に分けた形です。

### 2.1 プロセス

* **go-api（任意だが推奨）**

  * ジョブ作成・キャンセル・再試行・状態取得
  * Next.js から呼ばれる “制御面 API”
* **go-worker（任意）**

  * ジョブ制御（再試行・キャンセル・復旧）の実行
  * stale lock 回復、遷移ガード、運用オペレーションの集約
* **render-worker（必須, Node.js/TypeScript）**
  * render ジョブの実行主体（DB polling, Remotion SSR, upload, 完了更新）
* **go-reconciler（worker に内包でもOK）**

  * DB上の `queued` 取りこぼし再投入（Redis運用する場合）
  * `running` の stale lock 検知→復旧

---

## 3. データモデル（DB）— Go が “正” として扱うもの

`database-design.md` のテーブル設計を前提に、Go が強く依存するのは以下です。

### 3.1 `render_jobs`（実態は “汎用ジョブ” テーブル）

* `type job_type`：`render | transcribe | plan | codegen`
* `status job_status`：`queued | running | uploading | done | failed | cancel_requested | cancelled | dlq`
* `priority / attempt / max_attempts`
* `input jsonb`：ジョブ種別ごとの入力
* `locked_by / locked_at`：ワーカー占有
* `started_at / finished_at / error`

> 注意（設計ギャップ）
> `docs/todos/voice-recognition-system.md` は `video.analyze / asr.transcribe / asr.diarize / asr.merge` の粒度を推奨していますが、DBの `job_type` は現状 `transcribe` 1つです。
> **MVPでは `type=transcribe` の `input.pipeline_stage` で段階を表現**し、運用が見えたら `job_type` を拡張するのが現実的です。

### 3.2 `render_outputs`

* `job_id`, `kind output_kind (mp4/thumbnail/logs)`, `object_key`, `bytes`, `duration_ms`

### 3.3 `assets / edit_plans / code_artifacts`

* render 入力を組み立てるために参照（更新は最小限）

---

## 4. ジョブ状態遷移（State Machine）

### 4.1 共通ルール（全 type 共通）

* `queued -> running -> (uploading) -> done`
* 失敗：通常は `running/uploading -> failed`。永久エラー（`ERR_PERMANENT_*`）の場合は failed を経由せず `running/uploading -> dlq` に即時遷移
* キャンセル：`queued/running -> cancel_requested -> cancelled`
* `attempt < max_attempts` のときだけ再実行可能

### 4.2 "許可される遷移" を固定する

分散実行になるほど、ここを曖昧にすると事故ります。

| 現在               | 次にできる状態                               |
| ---------------- | ------------------------------------- |
| queued           | running / cancel_requested            |
| running          | uploading / failed / dlq / cancel_requested |
| uploading        | done / failed / dlq                   |
| cancel_requested | cancelled / failed                    |
| failed           | queued（再試行）/ dlq（リトライ上限）              |
| dlq              | queued（手動復帰）                          |
| done             | （終端）                                  |
| cancelled        | （終端）                                  |

> `failed -> queued`（再試行）は **実行主体が明示的に行う**（UIからの再試行は Go API を経由）
> `ERR_PERMANENT_*` は `running/uploading -> dlq` に即時遷移（failed を経由しない）
> **stale lock 復旧**は `running -> failed` に限定（attempt++）。復旧後は通常の failed ルールに従い、リトライ可能なら failed -> queued で再試行される

### 4.3 DLQ 移行ルール

| エラー分類 | リトライ | DLQ 移行タイミング |
|-----------|---------|------------------|
| `ERR_PERMANENT_*` | しない | 即時 |
| `ERR_TRANSIENT_*` | する | `attempt >= max_attempts` |
| `ERR_RESOURCE_*` | 条件付き | `attempt >= max_attempts` |
| cancelled | - | DLQ ではなく `cancelled` 終端 |

### 4.4 リトライ間隔（バックオフ）

```
next_run_at = now() + base_delay * (2 ^ attempt) + jitter
base_delay = 5秒
max_delay = 5分
jitter = 0〜1秒（ランダム）
```

`render_jobs.next_run_at` に計算結果を保存し、ワーカーは `WHERE next_run_at <= now()` で取得する。

---

## 5. キュー & ロック戦略（ここが設計の要）

`database-design.md` は「DBを source of truth」と明記しています。ここは賛成で、さらに踏み込んで **MVPは “DBをキューとして使う”** のが一番壊れにくいです。

## 5.1 推奨（MVP）：Postgres キュー（`FOR UPDATE SKIP LOCKED`）

* worker は DB から **優先度順に queued を取得→即 running に更新**（同一Tx）
* Redis は **不要**（将来の高速化で追加可能）

**メリット**

* 優先度/FIFOがDBインデックスで一貫
* Redis取りこぼし/二重実行の複雑性が消える
* 復旧が簡単（DBを見ればすべて分かる）

**デメリット**

* 高スループット時にDB負荷が増える（ただし初期は十分耐える）

## 5.2 代替：Redis主 + DB正（将来）

* enqueue は Redis（優先度キュー）に入れる
* dequeue 後に DB の `status=queued` を **CAS更新**して “確保” する
* reconciler が DB の queued をスキャンして Redis に再投入

**この方式は後から足す**のがよいです（初期からやると事故ポイントが増える）。

---

## 6. ジョブ入力 `render_jobs.input` の契約（Go側で固定）

`input jsonb` は自由度が高い反面、**契約が無いと壊れます**。Go側で “型” を決めておきます。

### 6.1 render ジョブ入力（例）

* `project_id`
* `edit_plan_id`（or `active_code_artifact_id`）
* `composition_id`（Remotion）
* `render_spec`：fps/size/duration など
* `artifacts`：

  * `code_artifact_id`
  * `assets[]`（必要なら解決済みで入れる）
* `output`：

  * `object_key_mp4`（例：`renders/{userId}/{projectId}/{jobId}/output.mp4`）
  * `object_key_logs`（任意）

### 6.2 transcribe ジョブ入力（MVP）

* `asset_id`
* `pipeline_stage`: `analyze | transcribe | diarize | merge | all`
* `params`：language_mode/model/vad/min_speakers/max_speakers 等
* `output_prefix`：`assets/{asset_id}/analysis/`

> `docs/todos/voice-recognition-system.md` の「全体音声で diarization → sceneへ割当」を前提に、`pipeline_stage=all` を基本にするのが安全です（分割は後で）。

---

## 7. Render Worker 実行モデル（Node / render）

### 7.1 実行ステップ（render）

1. **claim**：queued を running に（locked_by/locked_at/started_at）
2. **prepare**：必要な `edit_plan / code_artifact / assets` を参照
3. **render**：Remotion SSR を実行
4. **monitor**：進捗/ログを収集（最初は粗くてOK）
5. **uploading**：成果物を MinIO へ確定保存
6. **done**：`render_outputs` 作成、job を done に

### 7.2 失敗時

* `error` を詰める（短く要約）
* `attempt++`
* `attempt < max_attempts` なら `queued` に戻し、`next_run_at` を更新して再試行する

> `next_run_at` は MVP 必須カラムとして扱い、取得条件・バックオフ計算・再試行制御をこの値で統一する。

### 7.3 stale lock 回復

* `status=running` かつ `locked_at < now()-TTL` を検知
* その job を **`failed` に戻す**（attempt++）。遷移表に合わせて running -> queued は行わない。リトライ可能なら既存の failed -> queued ルールで再試行される
* Vast 側の孤児プロセスがあれば停止（可能なら）

---

## 8. Vast.ai Render Worker

### 8.1 アーキテクチャ（確定）

```
┌─────────────────────────────────────────────────────────────────┐
│                          Go Backend                              │
├─────────────────────────────────────────────────────────────────┤
│  go-api: POST /jobs/render → render_jobs INSERT (status=queued) │
│  go-reconciler: stale lock 検知、DLQ 移行                       │
└─────────────────────────────────────────────────────────────────┘
                              │
                              │ render_jobs テーブル（DB = Queue）
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│              Vast.ai Render Worker（Node.js/TypeScript）         │
├─────────────────────────────────────────────────────────────────┤
│  1. DB polling: SELECT ... FOR UPDATE SKIP LOCKED               │
│     WHERE type='render' AND status='queued'                     │
│     AND next_run_at <= now()                                    │
│                                                                 │
│  2. status → running, locked_by = worker_id                     │
│                                                                 │
│  3. MinIO から assets / code_artifacts を取得                   │
│                                                                 │
│  4. Remotion SSR 実行                                           │
│                                                                 │
│  5. 出力を MinIO にアップロード                                 │
│                                                                 │
│  6. render_outputs INSERT, status → done                        │
└─────────────────────────────────────────────────────────────────┘
```

### 8.2 決定事項

| 項目 | 決定 | 備考 |
|------|------|------|
| 通信方式 | 常駐 Worker + DB polling | Go と同じモデルで統一 |
| インスタンス数（MVP） | 1 台 | 運用後にスケール検討 |
| 実装言語 | Node.js/TypeScript | Remotion と同一環境 |
| レンダリングタイムアウト | 60 分（デフォルト） | ジョブ種類で変動可能 |
| Heartbeat 間隔 | 30 秒 | locked_at を定期更新 |
| stale lock TTL | 2 分 | Heartbeat 間隔の 4 倍 |

### 8.3 タイムアウト設定

ジョブ種類・設定に応じてタイムアウトを変動させる。

```jsonc
// render_jobs.input.render_spec
{
  "timeout_minutes": 60,  // デフォルト
  // または preset で指定
  "timeout_preset": "short" | "default" | "long"
}
```

| preset | 時間 | 用途 |
|--------|------|------|
| short | 30 分 | 短尺（〜5分）、軽い演出 |
| default | 60 分 | 通常 |
| long | 90 分 | 長尺（30分〜）、重い演出 |

### 8.4 ジョブ実行フロー（詳細）

```
1. claim（ジョブ取得）
   ├─ SELECT ... FOR UPDATE SKIP LOCKED
   │    WHERE type = 'render'
   │    AND status = 'queued'
   │    AND next_run_at <= now()
   │    ORDER BY priority DESC, next_run_at ASC
   │    LIMIT 1
   ├─ UPDATE: status = 'running'
   ├─ UPDATE: locked_by = '{worker_id}'
   ├─ UPDATE: locked_at = now()
   └─ UPDATE: started_at = now()

2. prepare（準備）
   ├─ input から project_id, code_artifact_id 取得
   ├─ MinIO から code manifest + file 群をダウンロード
   ├─ MinIO から assets をダウンロード
   └─ 一時ディレクトリに展開

3. render（レンダリング）
   ├─ Remotion bundle コマンド実行
   ├─ Remotion render コマンド実行
   ├─ Heartbeat: 30秒ごとに locked_at = now() を更新
   ├─ タイムアウト監視（input.render_spec.timeout_minutes）
   └─ 出力: output.mp4, thumbnail.jpg

4. upload（アップロード）
   ├─ UPDATE: status = 'uploading'
   ├─ MinIO に output.mp4 アップロード
   ├─ MinIO に thumbnail.jpg アップロード
   └─ MinIO に logs.txt アップロード（任意）

5. complete（完了）
   ├─ INSERT: render_outputs（mp4, thumbnail）
   ├─ UPDATE: status = 'done'
   ├─ UPDATE: finished_at = now()
   └─ 一時ディレクトリ削除

失敗時:
   ├─ error_code = 'ERR_...'
   ├─ error = エラーメッセージ
   ├─ attempt++
   ├─ ERR_PERMANENT_* → status = 'dlq'
   └─ それ以外 → status = 'failed', next_run_at = バックオフ計算
```

### 8.5 Heartbeat と孤児検知

```
Render Worker:
┌─────────────────────────────────────────┐
│ while rendering:                        │
│   UPDATE render_jobs                    │
│     SET locked_at = now()               │
│     WHERE id = {job_id}                 │
│   sleep(30s)                            │
└─────────────────────────────────────────┘

Go Reconciler:
┌─────────────────────────────────────────┐
│ SELECT * FROM render_jobs               │
│   WHERE status = 'running'              │
│   AND locked_at < now() - interval '2m' │
│                                         │
│ → attempt++ して failed/dlq に遷移      │
└─────────────────────────────────────────┘
```

### 8.6 Docker イメージ構成

```dockerfile
# vodai-render-worker
FROM node:20-slim

# Remotion 依存（Chrome/Chromium, ffmpeg）
RUN apt-get update && apt-get install -y \
    chromium \
    ffmpeg \
    fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY dist/ ./dist/

ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
ENV NODE_ENV=production

CMD ["node", "dist/worker.js"]
```

### 8.7 Worker ディレクトリ構成

```
render-worker/
├── src/
│   ├── index.ts           # エントリポイント
│   ├── worker.ts          # メインループ（polling, heartbeat）
│   ├── job/
│   │   ├── claim.ts       # ジョブ取得（FOR UPDATE SKIP LOCKED）
│   │   ├── execute.ts     # レンダリング実行
│   │   └── complete.ts    # 完了処理
│   ├── remotion/
│   │   ├── bundle.ts      # Remotion bundle
│   │   └── render.ts      # Remotion render
│   ├── storage/
│   │   └── minio.ts       # MinIO 操作
│   └── db/
│       └── postgres.ts    # DB 接続
├── Dockerfile
├── package.json
└── tsconfig.json
```

---

## 9. MinIO 連携

### 9.1 バケット構成

**環境ごとに単一バケット**を採用。

| 環境 | バケット名 |
|------|-----------|
| 開発 | `vodai-dev` |
| 本番 | `vodai-prod` |

パス prefix でデータ種別を分離し、ライフサイクルは prefix ごとに設定。

### 9.2 パス構造

```
{bucket}/
├── raw/{userId}/{projectId}/{assetId}/
│   └── original.{ext}              # アップロード元ファイル
│
├── proxy/{userId}/{projectId}/{assetId}/
│   └── preview.mp4                 # 軽量プレビュー用
│
├── audio/{userId}/{projectId}/{assetId}/
│   └── extracted.wav               # 音声抽出結果（16k/mono）
│
├── analysis/{userId}/{projectId}/{assetId}/
│   ├── scenes.json                 # シーン検出結果
│   ├── transcript.json             # 文字起こし結果
│   ├── speakers.json               # 話者分離結果
│   └── merged.json                 # 統合結果
│
├── artifacts/{userId}/{projectId}/{codeId}/
│   ├── manifest.json               # ファイル一覧（path, object_key, hash）
│   └── files/...                   # Remotion コードファイル群
│
├── renders/{userId}/{projectId}/{jobId}/
│   ├── output.mp4                  # レンダリング結果
│   ├── thumbnail.jpg               # サムネイル
│   └── logs.txt                    # レンダログ
│
└── temp/{userId}/{jobId}/
    └── ...                         # 一時ファイル（自動削除対象）
```

### 9.3 署名 URL 設定

| 用途 | 操作 | 有効期限 | 発行元 |
|------|------|----------|--------|
| アセットアップロード | PUT | 15 分 | Next.js API |
| プレビュー再生 | GET | 1 時間 | Next.js API |
| エクスポートダウンロード | GET | 24 時間 | Next.js API |
| Worker 内部取得 | GET | 5 分 | Go/Python Worker |
| Worker 内部アップロード | PUT | 30 分 | Render Worker |

### 9.4 ライフサイクルポリシー

| prefix | 保持期間 | 理由 |
|--------|----------|------|
| `temp/` | **1 日** | 一時ファイル、処理完了後は不要 |
| `raw/` | 無期限 | ユーザーの元素材 |
| `proxy/` | 無期限（MVP） | 再生成可能だが初期は保持 |
| `audio/` | 無期限（MVP） | 再生成可能だが初期は保持 |
| `analysis/` | 無期限 | 再実行コストが高い |
| `artifacts/` | 無期限 | コード履歴として保持 |
| `renders/` | 無期限 | ユーザーの成果物（課金対象） |

### 9.5 チェックサム検証

**MVP では MinIO の自動 ETag 検証に依存**。

| タイミング | 方式 | MVP |
|------------|------|-----|
| アップロード時 | `Content-MD5` ヘッダー | 任意 |
| ダウンロード後 | ETag 比較 | MinIO 自動 |
| DB 保存時 | `assets.checksum` | null 許可 |

### 9.6 アクセスパターン

#### フロントエンド → MinIO（署名 URL 経由）

```
ユーザー
    │ 1. アップロード要求
    ▼
Next.js API Route
    │ 2. presignedPutObject(bucket, key, 15*60)
    ▼
ユーザー
    │ 3. 直接アップロード（署名 URL へ PUT）
    ▼
MinIO
```

#### Worker → MinIO（直接アクセス）

```
Render Worker / Python Worker（内部ネットワーク）
    │
    │ MinIO SDK（アクセスキー認証）
    │ getObject / putObject
    ▼
MinIO
```

### 9.7 エラーコード

| エラー | エラーコード | リトライ |
|--------|-------------|----------|
| 接続タイムアウト | `ERR_TRANSIENT_MINIO` | する |
| バケット不存在 | `ERR_PERMANENT_NOT_FOUND` | しない |
| オブジェクト不存在 | `ERR_PERMANENT_NOT_FOUND` | しない |
| 権限エラー | `ERR_PERMANENT_AUTH` | しない |
| 容量超過 | `ERR_RESOURCE_DISK` | 条件付き |

---

## 10. Go API（推奨：Next.js から呼ばれる "制御面"）

Next.js は “原則CRUD” 方針なので、ジョブ作成の副作用は Go に寄せた方が一貫します。

### 10.1 エンドポイント案

* `POST /jobs/render`：render job 作成
* `POST /jobs/transcribe`：transcribe job 作成
* `GET /jobs/{id}`：状態取得
* `POST /jobs/{id}/cancel`
* `POST /jobs/{id}/retry`
* `GET /projects/{projectId}/outputs`（任意）

### 10.2 サービス間認証（確定）

**方式**: API Key + ネットワーク制限

```
外部（インターネット）
    │ HTTPS + Supabase JWT
    ▼
Next.js（ユーザー認証の境界）
    │ サービス間認証（API Key）
    ▼
内部ネットワーク
    ├─ Go API
    ├─ Python Worker
    └─ Render Worker
```

#### 認証フロー（Next.js → Go API）

```
Next.js API Route
    │
    │ POST /jobs/render
    │ Headers:
    │   Authorization: Bearer {SERVICE_TOKEN}
    │   X-Request-ID: {uuid}        ← 必須
    │   X-User-ID: {user_id}        ← Supabase JWT から取得済み
    │   Content-Type: application/json
    │
    ▼
Go API
    │
    ├─ 1. SERVICE_TOKEN を検証（定数時間比較）
    ├─ 2. X-User-ID を信頼（Next.js が検証済み）
    ├─ 3. X-Request-ID をログに記録
    └─ 4. 処理実行
```

#### トークン設計

| 項目 | 値 |
|------|-----|
| 形式 | ランダム文字列（英数字） |
| 長さ | 64 文字 |
| prefix | `svc_` |
| 例 | `svc_a1b2c3d4e5f6g7h8...` |

```bash
# 生成例
openssl rand -hex 32 | sed 's/^/svc_/'
```

#### ヘッダー規約

| ヘッダー | 必須 | 説明 |
|----------|------|------|
| `Authorization` | 必須 | `Bearer {SERVICE_TOKEN}` |
| `X-Request-ID` | 必須 | リクエスト追跡用 UUID |
| `X-User-ID` | 必須 | 認証済みユーザー ID |
| `Content-Type` | 必須 | `application/json` |
| `X-Idempotency-Key` | 任意 | 冪等性キー（ジョブ作成時） |

#### 検証ロジック（Go）

```go
func AuthMiddleware(expectedToken string) func(http.Handler) http.Handler {
    return func(next http.Handler) http.Handler {
        return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
            auth := r.Header.Get("Authorization")
            if !strings.HasPrefix(auth, "Bearer ") {
                http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
                return
            }
            token := strings.TrimPrefix(auth, "Bearer ")

            // 定数時間比較（タイミング攻撃対策）
            if subtle.ConstantTimeCompare([]byte(token), []byte(expectedToken)) != 1 {
                http.Error(w, `{"error":"unauthorized"}`, http.StatusUnauthorized)
                return
            }

            // X-Request-ID, X-User-ID を context に設定
            requestID := r.Header.Get("X-Request-ID")
            userID := r.Header.Get("X-User-ID")
            if requestID == "" || userID == "" {
                http.Error(w, `{"error":"bad_request"}`, http.StatusBadRequest)
                return
            }

            ctx := r.Context()
            ctx = context.WithValue(ctx, "request_id", requestID)
            ctx = context.WithValue(ctx, "user_id", userID)
            next.ServeHTTP(w, r.WithContext(ctx))
        })
    }
}
```

#### トークンローテーション（手動）

1. 新トークンを生成
2. Go API に新トークンを追加（環境変数 `GO_SERVICE_TOKENS=old,new`）
3. Next.js を新トークンでデプロイ
4. Go API から旧トークンを削除

#### エラーレスポンス

| HTTP Status | 状況 | レスポンス |
|-------------|------|-----------|
| 401 | トークンなし/不正 | `{"error": "unauthorized"}` |
| 400 | X-User-ID/X-Request-ID なし | `{"error": "bad_request"}` |

#### ログ・監視

| イベント | ログレベル |
|----------|-----------|
| 認証成功 | DEBUG |
| 認証失敗 | WARN（アラート対象） |

---

## 11. 設定管理

### 11.1 方針

| 項目 | 決定 |
|------|------|
| 設定方式 | **環境変数のみ**（MVP） |
| デフォルト値 | **コード内で定義** |
| 機密情報管理 | **環境変数**（将来 Vault 検討） |
| バリデーション | **起動時チェック**（不足で即終了） |
| ログマスキング | **必須**（機密情報をログに出さない） |

### 11.2 環境変数一覧

#### 共通（全コンポーネント）

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `DATABASE_URL` | 必須 | - | PostgreSQL 接続文字列 |
| `LOG_LEVEL` | 任意 | `info` | `debug` / `info` / `warn` / `error` |
| `LOG_FORMAT` | 任意 | `json` | `json` / `text` |
| `ENV` | 任意 | `development` | `development` / `production` |

#### MinIO

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `MINIO_ENDPOINT` | 必須 | - | エンドポイント |
| `MINIO_ACCESS_KEY` | 必須 | - | アクセスキー |
| `MINIO_SECRET_KEY` | 必須 | - | シークレットキー |
| `MINIO_BUCKET` | 必須 | - | バケット名 |
| `MINIO_USE_SSL` | 任意 | `false` | SSL 使用 |

#### Go API

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `GO_API_PORT` | 任意 | `8080` | リッスンポート |
| `GO_SERVICE_TOKEN` | 必須 | - | サービス間認証トークン |
| `GO_SERVICE_TOKENS` | 任意 | - | ローテーション用（カンマ区切り） |

#### Go Worker / Reconciler

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `WORKER_ID` | 任意 | ホスト名 | ワーカー識別子 |
| `WORKER_CONCURRENCY` | 任意 | `5` | 並列ジョブ数 |
| `STALE_LOCK_TTL_SECONDS` | 任意 | `120` | stale lock 判定秒数 |
| `RECONCILE_INTERVAL_SECONDS` | 任意 | `60` | reconciler 実行間隔 |

#### Render Worker（Node.js）

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `RENDER_WORKER_ID` | 任意 | ホスト名 | ワーカー識別子 |
| `RENDER_TIMEOUT_MINUTES` | 任意 | `60` | デフォルトタイムアウト |
| `RENDER_HEARTBEAT_SECONDS` | 任意 | `30` | Heartbeat 間隔 |
| `PUPPETEER_EXECUTABLE_PATH` | 必須 | - | Chrome パス |

#### Python Worker

| 変数名 | 必須 | デフォルト | 説明 |
|--------|------|-----------|------|
| `PYTHON_WORKER_ID` | 任意 | ホスト名 | ワーカー識別子 |
| `HF_TOKEN` | 必須 | - | Hugging Face トークン |
| `ANTHROPIC_API_KEY` | 必須 | - | Claude API キー |
| `WHISPER_MODEL` | 任意 | `large-v3-turbo` | Whisper モデル |

### 11.3 設定構造体（Go）

```go
type Config struct {
    // 共通
    DatabaseURL string `env:"DATABASE_URL,required"`
    LogLevel    string `env:"LOG_LEVEL" envDefault:"info"`
    LogFormat   string `env:"LOG_FORMAT" envDefault:"json"`
    Env         string `env:"ENV" envDefault:"development"`

    // MinIO
    MinIOEndpoint  string `env:"MINIO_ENDPOINT,required"`
    MinIOAccessKey string `env:"MINIO_ACCESS_KEY,required"`
    MinIOSecretKey string `env:"MINIO_SECRET_KEY,required"`
    MinIOBucket    string `env:"MINIO_BUCKET,required"`
    MinIOUseSSL    bool   `env:"MINIO_USE_SSL" envDefault:"false"`

    // API
    APIPort       int    `env:"GO_API_PORT" envDefault:"8080"`
    ServiceToken  string `env:"GO_SERVICE_TOKEN,required"`
    ServiceTokens string `env:"GO_SERVICE_TOKENS"` // カンマ区切り

    // Worker
    WorkerID        string `env:"WORKER_ID"`
    Concurrency     int    `env:"WORKER_CONCURRENCY" envDefault:"5"`
    StaleLockTTL    int    `env:"STALE_LOCK_TTL_SECONDS" envDefault:"120"`
    ReconcileInterval int  `env:"RECONCILE_INTERVAL_SECONDS" envDefault:"60"`
}

func (c *Config) GetWorkerID() string {
    if c.WorkerID != "" {
        return c.WorkerID
    }
    hostname, _ := os.Hostname()
    return hostname
}
```

### 11.4 起動時バリデーション

```go
func ValidateConfig(cfg *Config) error {
    var errs []string

    if cfg.DatabaseURL == "" {
        errs = append(errs, "DATABASE_URL is required")
    }
    if cfg.MinIOEndpoint == "" {
        errs = append(errs, "MINIO_ENDPOINT is required")
    }
    if cfg.MinIOAccessKey == "" {
        errs = append(errs, "MINIO_ACCESS_KEY is required")
    }
    if cfg.MinIOSecretKey == "" {
        errs = append(errs, "MINIO_SECRET_KEY is required")
    }
    if cfg.MinIOBucket == "" {
        errs = append(errs, "MINIO_BUCKET is required")
    }
    if cfg.ServiceToken == "" && cfg.ServiceTokens == "" {
        errs = append(errs, "GO_SERVICE_TOKEN or GO_SERVICE_TOKENS is required")
    }

    if len(errs) > 0 {
        return fmt.Errorf("config validation failed:\n  - %s", strings.Join(errs, "\n  - "))
    }
    return nil
}
```

### 11.5 ログマスキング

```go
// 機密情報をログに出さない
func (c Config) LogSafe() map[string]any {
    return map[string]any{
        "database_url":   maskURL(c.DatabaseURL),
        "minio_endpoint": c.MinIOEndpoint,
        "minio_bucket":   c.MinIOBucket,
        "log_level":      c.LogLevel,
        "env":            c.Env,
        "api_port":       c.APIPort,
        "concurrency":    c.Concurrency,
        // SECRET_KEY, TOKEN 等は含めない
    }
}

func maskURL(url string) string {
    // postgres://user:password@host → postgres://user:***@host
    re := regexp.MustCompile(`://([^:]+):([^@]+)@`)
    return re.ReplaceAllString(url, "://$1:***@")
}
```

### 11.6 環境別 .env ファイル例

```bash
# .env.development
DATABASE_URL=postgres://vodai:vodai@localhost:5432/vodai_dev?sslmode=disable
MINIO_ENDPOINT=localhost:9000
MINIO_ACCESS_KEY=minioadmin
MINIO_SECRET_KEY=minioadmin
MINIO_BUCKET=vodai-dev
GO_SERVICE_TOKEN=svc_dev_token_for_local_development_only
LOG_LEVEL=debug
ENV=development
```

```bash
# .env.production（実際は Secret 管理）
DATABASE_URL=postgres://vodai:xxx@prod-db:5432/vodai?sslmode=require
MINIO_ENDPOINT=minio.internal:9000
MINIO_ACCESS_KEY=xxx
MINIO_SECRET_KEY=xxx
MINIO_BUCKET=vodai-prod
GO_SERVICE_TOKEN=svc_xxx
LOG_LEVEL=info
ENV=production
```

---

## 12. 監視・可観測性

### 12.1 方針

| 項目 | 決定 |
|------|------|
| ログフォーマット | **JSON** |
| ログ出力先 | **stdout**（コンテナ標準） |
| メトリクス形式 | **Prometheus** |
| メトリクスエンドポイント | **`/metrics`** |
| トレース | **後回し**（MVP では実装しない） |

### 12.2 ログ設計

#### フォーマット

```json
{
  "timestamp": "2024-01-01T00:00:00.000Z",
  "level": "info",
  "message": "job started",
  "service": "go-worker",
  "worker_id": "worker-1",
  "request_id": "abc-123",
  "job_id": "job-456",
  "job_type": "render",
  "user_id": "user-789",
  "duration_ms": 1234,
  "error": null
}
```

#### ログレベル使い分け

| レベル | 用途 | 例 |
|--------|------|-----|
| `debug` | 開発時の詳細 | SQL クエリ、HTTP リクエスト詳細 |
| `info` | 正常動作の記録 | ジョブ開始/完了、API リクエスト |
| `warn` | 問題の兆候 | リトライ発生、認証失敗 |
| `error` | 障害 | ジョブ失敗、DB 接続エラー |

#### 必須フィールド

| フィールド | 必須 | 説明 |
|------------|------|------|
| `timestamp` | 必須 | ISO8601 |
| `level` | 必須 | ログレベル |
| `message` | 必須 | 人間が読める説明 |
| `service` | 必須 | `go-api` / `go-worker` / `render-worker` / `python-worker` |
| `request_id` | 条件付き | API リクエスト時 |
| `job_id` | 条件付き | ジョブ処理時 |
| `user_id` | 条件付き | ユーザー関連処理時 |
| `error` | 条件付き | エラー時のみ |
| `duration_ms` | 条件付き | 処理完了時 |

### 12.3 メトリクス設計

#### ジョブ関連

| メトリクス | 型 | ラベル |
|------------|-----|--------|
| `vodai_job_total` | Counter | `type`, `status` |
| `vodai_job_duration_seconds` | Histogram | `type` |
| `vodai_job_queue_depth` | Gauge | `type` |
| `vodai_job_retry_total` | Counter | `type`, `error_code` |
| `vodai_job_dlq_total` | Counter | `type`, `error_code` |

#### API 関連

| メトリクス | 型 | ラベル |
|------------|-----|--------|
| `vodai_http_requests_total` | Counter | `method`, `path`, `status` |
| `vodai_http_request_duration_seconds` | Histogram | `method`, `path` |

#### Worker 関連

| メトリクス | 型 | ラベル |
|------------|-----|--------|
| `vodai_worker_active_jobs` | Gauge | `worker_id`, `type` |
| `vodai_worker_heartbeat_timestamp` | Gauge | `worker_id` |

#### インフラ関連

| メトリクス | 型 | ラベル |
|------------|-----|--------|
| `vodai_db_query_duration_seconds` | Histogram | `query_type` |
| `vodai_minio_operation_duration_seconds` | Histogram | `operation` |

### 12.4 アラート条件

| 条件 | 重要度 |
|------|--------|
| `vodai_job_queue_depth > 100` が 5 分継続 | Warning |
| `vodai_job_dlq_total` が 1 分間に 5 以上増加 | Critical |
| `vodai_worker_heartbeat_timestamp` が 3 分間更新なし | Critical |
| 認証失敗が 1 分間に 10 回以上 | Warning |
| API 5xx が 1 分間に 10 回以上 | Critical |

### 12.5 相関 ID の伝搬

```
Next.js (X-Request-ID 生成)
    │ X-Request-ID: abc-123
    ▼
Go API (ログに記録、job.input に保存)
    │ render_jobs.input.request_id = "abc-123"
    ▼
Render Worker (job から取得、ログに記録)
    │ ログ: {"request_id": "abc-123", "job_id": "..."}
    ▼
完了
```

### 12.6 採用/後回し（MVP）

| 分類 | 採用（MVP） | 後回し |
|------|-------------|--------|
| ログ | JSON 構造化ログ | ログ集約基盤の高度な加工 |
| 出力先 | stdout（コンテナ標準出力） | ファイル出力・ローカルローテーション |
| メトリクス | Prometheus（`/metrics`） | OpenTelemetry Metrics への統合 |
| トレース | - | 分散トレース（OTel Trace / Jaeger） |
| ヘルス | `live` + `ready` の 2 本立て | 単一エンドポイント運用 |

### 12.7 30s 監視間隔の基準

MVP は監視間隔を **30 秒**に統一する。

| 項目 | 設定値 | 備考 |
|------|--------|------|
| Prometheus `scrape_interval` | `30s` | `go-api` / `go-worker` / `render-worker` を対象 |
| Prometheus `evaluation_interval` | `30s` | ルール評価頻度 |
| Worker heartbeat 更新 | `30s` | `locked_at` を更新 |
| 外形監視（`/health/*`） | `30s` | 死活監視の最小単位 |

### 12.8 `live+ready` 判定ポリシー

| エンドポイント | 用途 | 判定基準 |
|----------------|------|----------|
| `/health/live` | プロセス生存確認 | プロセスが応答可能なら 200。DB/MinIO 依存は持たない |
| `/health/ready` | 受け付け可能性確認 | shutdown 中は 503、DB 疎通不可は 503、それ以外は 200 |

`ready` が 503 の間は新規リクエスト・新規ジョブ取得を停止し、`live` は維持して graceful shutdown を完了させる。

---

## 13. Graceful Shutdown

### 13.1 設定

| 変数名 | デフォルト | 説明 |
|--------|-----------|------|
| `SHUTDOWN_TIMEOUT_SECONDS` | `30` | シャットダウン待機時間 |

### 13.2 シャットダウンシーケンス

```
SIGTERM 受信
    │
    ├─ 1. ヘルスチェック → unhealthy に変更
    │     （新規リクエスト/ジョブ取得を停止）
    │
    ├─ 2. 実行中ジョブの完了を待機（最大 30 秒）
    │
    ├─ 3. タイムアウト時
    │     └─ locked_at を更新せず終了
    │        （reconciler が stale として検知/復旧）
    │
    └─ 4. プロセス終了
```

### 13.3 ヘルスチェックエンドポイント

| エンドポイント | 用途 | 正常時 | 異常時 |
|----------------|------|--------|--------|
| `/health/live` | プロセス生存確認 | 200 | 503 |
| `/health/ready` | リクエスト受付可能か | 200 | 503 |

```go
// /health/live
func LiveHandler(w http.ResponseWriter, r *http.Request) {
    w.WriteHeader(http.StatusOK)
    w.Write([]byte(`{"status":"ok"}`))
}

// /health/ready
func ReadyHandler(isShuttingDown *atomic.Bool, db *sql.DB) http.HandlerFunc {
    return func(w http.ResponseWriter, r *http.Request) {
        if isShuttingDown.Load() {
            w.WriteHeader(http.StatusServiceUnavailable)
            w.Write([]byte(`{"status":"shutting_down"}`))
            return
        }
        if err := db.PingContext(r.Context()); err != nil {
            w.WriteHeader(http.StatusServiceUnavailable)
            w.Write([]byte(`{"status":"db_unavailable"}`))
            return
        }
        w.WriteHeader(http.StatusOK)
        w.Write([]byte(`{"status":"ok"}`))
    }
}
```

### 13.4 Go 実装例

```go
func main() {
    ctx, cancel := context.WithCancel(context.Background())
    defer cancel()

    isShuttingDown := &atomic.Bool{}

    // シグナルハンドリング
    sigCh := make(chan os.Signal, 1)
    signal.Notify(sigCh, syscall.SIGTERM, syscall.SIGINT)

    go func() {
        <-sigCh
        log.Info("shutdown signal received")
        isShuttingDown.Store(true)

        // 実行中ジョブの完了を待機
        shutdownCtx, shutdownCancel := context.WithTimeout(
            context.Background(),
            30*time.Second,
        )
        defer shutdownCancel()

        worker.Shutdown(shutdownCtx)
        cancel()
    }()

    server.ListenAndServe(ctx, isShuttingDown)
}
```

### 13.5 Worker のシャットダウン

```go
func (w *Worker) Shutdown(ctx context.Context) {
    w.stopPolling() // 新規ジョブ取得を停止

    done := make(chan struct{})
    go func() {
        w.wg.Wait() // 全ジョブ完了
        close(done)
    }()

    select {
    case <-done:
        log.Info("all jobs completed gracefully")
    case <-ctx.Done():
        log.Warn("shutdown timeout, abandoning jobs")
    }
}
```

---

## 14. Go のディレクトリ（Go側設計に合わせた確定案）

```text
backend/
  cmd/
    api/
    worker/

  internal/
    app/
      api/            # job API（作成/キャンセル/再試行/参照）
      worker/         # reconciler, retry/cancel orchestration

    domain/
      job/            # 状態遷移・不変条件（最重要）
      render/         # render入力契約、出力契約

    usecase/
      jobs/           # Create/Cancel/Retry/Get
      render/         # render job orchestration (create/cancel/query)

    infra/
      db/postgres/    # render_jobs, render_outputs repo
      storage/s3/     # MinIO
      external/vastai/
      external/renderworker/

    observability/
      logger/
      metrics/
```

---

## 15. Python Worker との接続点（Go側の取り決め）

MVPで混乱しやすいのは「誰が job status を更新するか」です。

### 推奨ルール（壊れにくい）

* **job の status は “実行主体が更新”**

  * render は Node render-worker が更新
  * transcribe/plan/codegen は Python-worker が更新
* ただし **遷移ルール（許可遷移）と stale lock 回復の責務は Go に置く**
  → Python は “実行して結果を書く” に集中させる

これで、あなたが以前求めていた「Go=制御面、Python=実行面」を崩さず、実装も過剰に複雑になりません。

---

## 16. plan / codegen ジョブの定義

### 16.1 役割

| ジョブ | 目的 | 実行主体 |
|--------|------|----------|
| **plan** | ユーザー意図から「編集要件」を構造化 | Python (LLM対話) |
| **codegen** | 要件から Remotion React コードを生成 | Python → Claude API |

```
ユーザー発話
    ↓
  plan（Python LLM）
    ↓ 構造化された要件
  codegen（Python → Claude API）
    ↓ React コード
  code_artifacts に保存
```

### 16.2 plan ジョブ

#### 責務

* ユーザーの自然言語指示を「編集要件」に変換
* 嗜好メモリ（preference_profiles）を参照して補完
* 曖昧な指示は明確化（必要なら対話継続を促す）
* **コード生成はしない**（codegen に渡す契約を作るだけ）

#### input 契約

```jsonc
{
  "project_id": "uuid",
  "user_id": "uuid",
  "conversation_id": "uuid",
  "user_message": "字幕をもっと大きくして、フォントは丸ゴシックで",
  "context": {
    "current_edit_plan_id": "uuid",
    "asset_ids": ["uuid"],
    "transcript_id": "uuid | null"
  },
  "options": {
    "include_preferences": true,
    "max_clarifications": 2
  }
}
```

#### output 契約

```jsonc
{
  "status": "ready | needs_clarification | failed",
  "requirements": {
    "summary": "字幕のフォントサイズを大きくし、丸ゴシック系フォントに変更",
    "changes": [
      {
        "target": "subtitle",
        "property": "fontSize",
        "action": "increase",
        "value": null,
        "constraint": "現在より大きく"
      },
      {
        "target": "subtitle",
        "property": "fontFamily",
        "action": "set",
        "value": "rounded-gothic",
        "constraint": null
      }
    ],
    "affected_components": ["SubtitleOverlay"],
    "preferences_applied": [
      { "id": "pref-123", "key": "subtitle.position", "value": "bottom" }
    ]
  },
  "clarification": null,
  "error": null
}
```

#### 状態遷移の特殊性

* `needs_clarification` の場合、ジョブは `done` になるが対話は継続
* 対話継続時は新しい plan ジョブを作成（前回の output を context に含める）

### 16.3 codegen ジョブ

#### 責務

* plan の output（requirements）を受け取り、React コードを生成
* Claude API を呼び出し（Python が制御）
* 生成コードの静的検査（禁止API、危険パターン）
* `code_artifacts` への保存

#### input 契約

```jsonc
{
  "project_id": "uuid",
  "user_id": "uuid",
  "plan_job_id": "uuid",
  "requirements": { /* plan の output.requirements */ },
  "base_artifact": {
    "code_artifact_id": "uuid",
    "object_key_manifest": "artifacts/{userId}/{projectId}/{codeId}/manifest.json",
    "object_key_prefix": "artifacts/{userId}/{projectId}/{codeId}/files/"
  },
  "generation_mode": "diff | full",
  "constraints": {
    "allowed_imports": ["remotion", "@remotion/player", "react"],
    "max_components": 10,
    "template_version": "v1"
  }
}
```

#### output 契約

```jsonc
{
  "status": "success | validation_failed | generation_failed",
  "artifact": {
    "code_artifact_id": "uuid",
    "kind": "generated",
    "object_key_manifest": "artifacts/{userId}/{projectId}/{newCodeId}/manifest.json",
    "object_key_prefix": "artifacts/{userId}/{projectId}/{newCodeId}/files/",
    "parent_id": "uuid",
    "diff_summary": "字幕コンポーネントのfontSize/fontFamily変更"
  },
  "validation": {
    "passed": true,
    "warnings": [],
    "errors": []
  },
  "claude_usage": {
    "input_tokens": 1234,
    "output_tokens": 567,
    "model": "claude-sonnet-4-20250514"
  },
  "error": null
}
```

#### 静的検査（validation）

| チェック項目 | 説明 |
|--------------|------|
| 禁止 import | `fs`, `child_process`, `eval` 等 |
| 禁止 API | `fetch`（外部通信）、`localStorage` 等 |
| 構文エラー | TypeScript パース可能か |
| 無限ループ候補 | `while(true)` 等のパターン |
| テンプレート準拠 | 必須 export、型定義の存在 |

### 16.4 Go/Python 責務分担

```
┌─────────────────────────────────────────────────────────────┐
│                          Go                                  │
├─────────────────────────────────────────────────────────────┤
│  - plan/codegen ジョブの作成（API経由）                      │
│  - 遷移ルール管理・API経由の制御（再試行/キャンセル）          │
│  - stale lock 回復                                          │
│  - usage_events への課金データ記録（tokens）                 │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ DB polling
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                         Python                               │
├─────────────────────────────────────────────────────────────┤
│  - plan: LLM対話、意図抽出、嗜好メモリ参照                   │
│  - codegen: Claude API 呼び出し、静的検査                   │
│  - code_artifacts への保存                                  │
│  - transcribe/plan/codegen の job status 更新                 │
└─────────────────────────────────────────────────────────────┘
```

render の job status 更新は Node render-worker が担当する。

### 16.5 ジョブ間依存

```
plan ジョブ
    │ requirements（構造化された要件）
    ▼
codegen ジョブ
    │ code_artifact_id（生成されたコード）
    ▼
render ジョブ（ユーザーがエクスポート時）
```

依存は `codegen.input.plan_job_id` で表現（MVP）。

### 16.6 Go API 追加エンドポイント

* `POST /jobs/plan`：plan job 作成
* `POST /jobs/codegen`：codegen job 作成

---

## 17. テスト戦略（P3: 実装と並行）

`docs/implementation/backend-implementation-order.md` の **Step 9（テスト戦略）** を受け、MVP は「実装と並行して最小限から積み上げる」方針を採用する。

### 17.1 方針

| 項目 | 決定 |
|------|------|
| 優先度 | **P3** |
| 状態 | **未定義 → 本節で方針定義** |
| 進め方 | **実装と並行**（機能追加時に必要テストを同時追加） |
| 目的 | 状態遷移の破壊防止、回帰の早期検知、リリース判断の安定化 |

### 17.2 テスト種別

| 種別 | 対象 | 方針 |
|------|------|------|
| 単体 | `domain` / `usecase` | モック使用。状態遷移・エラー分類・リトライ計算を重点検証 |
| 統合 | `infra`（Postgres/MinIO） | DB キュー取得、`next_run_at`、`FOR UPDATE SKIP LOCKED` の動作を実環境に近い形で検証 |
| E2E | API → Worker → 出力 | 限定シナリオのみ（スモーク）。毎PRで重いケースは回さない |

### 17.3 MVP の必須テスト対象

1. **状態遷移表の検証**（許可遷移/禁止遷移）
2. **リトライと DLQ 条件**（`ERR_PERMANENT_*` 即時 DLQ、`attempt >= max_attempts`）
3. **ジョブ取得の排他**（二重取得しないこと）
4. **stale lock 回復**（TTL 超過時は running -> failed に限定した復旧）
5. **キャンセル遷移**（queued/running -> cancel_requested -> cancelled）
6. **`/health/live` と `/health/ready`**（shutdown 中・DB障害時のステータス）

### 17.4 実装並行ルール

| 実装内容 | 同時に追加するテスト |
|----------|----------------------|
| `domain/job` の変更 | 単体テスト（遷移・不変条件） |
| `usecase/jobs` の変更 | 単体テスト（分岐・エラー分類） |
| DB クエリ変更 | 統合テスト（取得順・ロック・再実行時刻） |
| API 追加/変更 | ハンドラテスト（入力検証・認可・HTTP ステータス） |

### 17.5 未確定事項（実装時に決定）

- テスト用 DB セットアップ方式（testcontainers か共有検証DBか）
- MinIO をモックにするか、コンテナ実体で検証するか
- Vast/GPU を含む重い E2E を CI 対象外にする範囲

