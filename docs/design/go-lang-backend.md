# Go Backend 設計書（VODAI / Core）

## 1. 位置づけとスコープ

### 1.1 Go の責務（確定）

* **ジョブ管理（状態遷移・ロック・リトライ・キャンセル・復旧）**
* **エクスポート（Remotion SSR）**の実行制御（Vast.ai 連携含む）
* **AIパイプライン制御**のハブ（ただし *重い推論そのもの* は Python 側）
* DB はアプリDBへアクセス可（ただし UI CRUD は Next.js に寄せる方針を維持）

### 1.2 非スコープ（初期）

* ユーザー向け CRUD（projects 等）を Go で提供しない
  → Next.js が担当
* Whisper / diarization / scenedetect の実行本体（Python が担当）

## 4. ジョブ状態遷移（State Machine）

### 4.1 共通ルール（全 type 共通）

* `queued -> running -> (uploading) -> done`
* 失敗：通常は `running/uploading -> failed`。永久エラー（`ERR_PERMANENT_*`）の場合は failed を経由せず `running/uploading -> dlq` に即時遷移
* キャンセル：`queued/running -> cancel_requested -> cancelled`
* `attempt < max_attempts` のときだけ再実行可能

### 4.2 許可遷移テーブル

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

> `ERR_PERMANENT_*` は `running/uploading -> dlq` に即時遷移（failed を経由しない）
> **stale lock 復旧**は `running -> failed` に限定（attempt++）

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
base_delay = 5秒, max_delay = 5分, jitter = 0〜1秒
```

---

## 5. キュー戦略

* MVPは **Postgres キュー（`FOR UPDATE SKIP LOCKED`）** を採用。Redis は不要（将来の高速化で追加可能）
* worker は DB から優先度順に queued を取得→即 running に更新（同一Tx）

---

## 6. status 更新の責務境界

* **job の status は "実行主体が更新"する**
  * render → Node render-worker が更新
  * transcribe/plan/codegen → Python Worker が更新
* **遷移ルール（許可遷移）と stale lock 回復の責務は Go に置く**
  * Go = 制御面、Python/Node = 実行面
