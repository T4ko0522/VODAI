## 設計方針

* `auth.users` を正にして、アプリ側は `profiles`（=ユーザー拡張）を持つ
* 原則 `user_id` を置き、RLSは `user_id` で分離（`email_verifications` は例外）
* 「一覧系」は `project_id` に集約して探索しやすく（`user_id`, `project_id` 複合index）
* ジョブやAI処理は 状態遷移が重要なので、`status` と `attempt` と `locked_at` を用意
* 生成物/素材は minioのobject key をDBに保存（minioの実体はDBに入れない）
* **RLSはキャッシュパターン `(SELECT auth.uid())` を使用**（100倍高速化）
* **全テーブルに `updated_at` 自動更新トリガーを適用**
* **FK制約は `ON DELETE` 動作を明示**

---

## コアER

* `profiles (1)` ── `projects (N)`
* `projects (1)` ── `assets (N)`
* `assets (1)` ── `transcripts (0..1)` ── `subtitle_segments (N)`
* `projects (1)` ── `code_artifacts (N)` / `edit_plans (0..N, active=1)`
* `projects (1)` ── `render_jobs (N)` ── `render_outputs (0..N)`
* `profiles (1)` ── `preference_profiles (1..N)`（粒度を `user` / `project` にできる）
* `email_verifications`（スタンドアロン、service role のみ）

---

## ENUM

```sql
-- 既存
CREATE TYPE asset_type AS ENUM ('video', 'audio', 'image');
CREATE TYPE asset_status AS ENUM ('uploaded', 'processing', 'ready', 'failed');
CREATE TYPE job_type AS ENUM ('render', 'transcribe', 'plan', 'codegen');
CREATE TYPE job_status AS ENUM ('queued', 'running', 'uploading', 'done', 'failed', 'dlq', 'cancel_requested', 'cancelled');
-- dlq: Dead Letter Queue（リトライ上限到達 or 恒久的エラー）
CREATE TYPE code_kind AS ENUM ('preset', 'generated', 'manual');
CREATE TYPE artifact_format AS ENUM ('tsx', 'json', 'md', 'zip');
CREATE TYPE platform AS ENUM ('web', 'api', 'worker');

-- 追加
CREATE TYPE project_status AS ENUM ('active', 'archived');
CREATE TYPE output_kind AS ENUM ('mp4', 'thumbnail', 'logs');
CREATE TYPE transcript_format AS ENUM ('srt', 'vtt', 'ass', 'json');
CREATE TYPE preference_scope AS ENUM ('user', 'project');
CREATE TYPE preference_source AS ENUM ('chat', 'accept_reject', 'manual', 'system');
CREATE TYPE actor_type AS ENUM ('user', 'system', 'worker');
CREATE TYPE usage_type AS ENUM ('llm_tokens', 'render_seconds', 'storage_bytes', 'egress_bytes');
```

---

## 共通トリガー

```sql
-- updated_at 自動更新トリガー（全テーブルに適用）
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 適用例
CREATE TRIGGER profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
-- 他テーブルも同様に適用
```

---

### 1 > profiles（ユーザー拡張）

* `id uuid pk`（= auth.users.id）
* `display_name text`
* `avatar_url text`
* `plan text not null default 'free'`
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**constraints**

* `plan IN ('free', 'pro', 'enterprise')`

**RLS**: `id = (SELECT auth.uid())` のみ read/write

---

### 2 > email_verifications（メール認証OTP）

サインアップのメール確認フロー用。**service role のみ利用**を前提（RLS不要/非公開）。

* `id uuid pk default gen_random_uuid()`
* `email text not null`
* `token text not null`
* `password text not null`
* `username text not null`
* `expires_at timestamptz not null`
* `created_at timestamptz not null default now()`

**index**

* `(email)`
* `(email, token)`

**備考**

* 期限切れレコードは定期削除（pg_cron等）を想定

---

### 3 > projects（動画編集プロジェクト）

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `title text not null`
* `description text`
* `status project_status not null default 'active'`
* `source_asset_id uuid null` → `assets(id) ON DELETE SET NULL`
* `thumbnail_object_key text null`（MinIO オブジェクトキー。サムネイル画像。自動生成または手動で設定）
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`
* `deleted_at timestamptz null`（ソフトデリート）

**constraints**

* `deleted_at IS NULL OR deleted_at > created_at`

**index**

* `(user_id)` — RLS用
* `(user_id, created_at desc)`
* `(user_id, status)`
* `(user_id, created_at desc) WHERE deleted_at IS NULL` — アクティブレコード用部分インデックス

---

### 4 > assets（素材：video/audio/image）

minioのキー設計が明確なので、DBには **キーとメタ**を置きます。

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid not null` → `projects(id) ON DELETE CASCADE`
* `type asset_type not null`
* `status asset_status not null default 'uploaded'`
* `filename text`
* `content_type text`
* `bytes bigint`
* `duration_ms int null`（video/audio）
* `width int null`, `height int null`（video/image）
* `object_key_original text not null`（例: `raw/{userId}/{projectId}/{assetId}/original.mp4`）
* `object_key_proxy text null`（プレビュー用）
* `checksum text null`（任意）
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`
* `deleted_at timestamptz null`

**constraints**

* `bytes IS NULL OR bytes >= 0`
* `duration_ms IS NULL OR duration_ms >= 0`
* `width IS NULL OR width > 0`
* `height IS NULL OR height > 0`
* `deleted_at IS NULL OR deleted_at > created_at`

**index**

* `(user_id)` — RLS用
* `(project_id, created_at desc)`
* `(project_id, created_at desc) WHERE deleted_at IS NULL` — アクティブレコード用

---

### 5 > transcripts（Whisper結果）

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid not null` → `projects(id) ON DELETE CASCADE`
* `asset_id uuid not null unique` → `assets(id) ON DELETE CASCADE`
* `format transcript_format not null default 'srt'`
* `language text null`（`ja|en|...`）
* `object_key_srt text null`（統一命名: object_key_*）
* `srt_bytes bigint null`（object_key_srtがnullならnull許可）
* `model text null`（`whisper-large-v3`等）
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**constraints**

* `srt_bytes IS NULL OR srt_bytes >= 0`
* `(object_key_srt IS NULL AND srt_bytes IS NULL) OR (object_key_srt IS NOT NULL AND srt_bytes IS NOT NULL)`

**index**

* `(user_id)` — RLS用
* `(project_id)`
* `(asset_id)`

---

### 6 > subtitle_segments（字幕セグメント）

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid not null` → `projects(id) ON DELETE CASCADE`
* `asset_id uuid not null` → `assets(id) ON DELETE CASCADE`
* `transcript_id uuid not null` → `transcripts(id) ON DELETE CASCADE`
* `idx int not null`（順序）
* `start_ms int not null`
* `end_ms int not null`
* `text text not null`
* `confidence real null`
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**constraints**

* `idx >= 0`
* `start_ms >= 0`
* `end_ms > start_ms`
* `confidence IS NULL OR (confidence >= 0.0 AND confidence <= 1.0)`

**unique**

* `(transcript_id, idx)` unique

**index**

* `(user_id)` — RLS用
* `(transcript_id, start_ms)` — 範囲クエリ用
* `(project_id, asset_id)`

---

### 7 > edit_plans（「現在の編集状態」）

履歴保持のため、1 project に対して複数の edit_plan を許可し、`is_active = true` は1つのみ。

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid not null` → `projects(id) ON DELETE CASCADE`
* `active_code_artifact_id uuid null` → `code_artifacts(id) ON DELETE SET NULL`
* `active_preset_artifact_id uuid null` → `code_artifacts(id) ON DELETE SET NULL`
* `active_subtitle_srt_key text null`
* `config jsonb not null default '{}'`（字幕ON/OFFなど軽い状態）
* `is_active boolean not null default true`
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**unique**

* `(project_id) WHERE is_active = true` — 部分ユニーク（アクティブは1つのみ）

**index**

* `(user_id)` — RLS用
* `(project_id, is_active)`
* `(active_code_artifact_id) WHERE active_code_artifact_id IS NOT NULL`
* `(active_preset_artifact_id) WHERE active_preset_artifact_id IS NOT NULL`

---

### 8 > code_artifacts（Remotion Reactコード/プリセット/差分）

コード本体は MinIO にファイル単位で保存し、DB には manifest/prefix などのメタ情報を保持する。

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid not null` → `projects(id) ON DELETE CASCADE`
* `kind code_kind not null`
* `format artifact_format not null`
* `storage_mode text not null default 'files'`（`files` / `bundle`）
* `title text`
* `object_key_prefix text null`（例: `artifacts/{userId}/{projectId}/{codeId}/files/`）
* `object_key_manifest text null`（例: `artifacts/{userId}/{projectId}/{codeId}/manifest.json`）
* `object_key_bundle text null`（レガシー互換用）
* `bytes bigint not null default 0`
* `etag text null`
* `sha256 text null`
* `source text null`（`llm:claude` / `manual`）
* `parent_id uuid null` → `code_artifacts(id) ON DELETE SET NULL`（自己参照）
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**constraints**

* `bytes >= 0`
* `storage_mode IN ('files', 'bundle')`
* `storage_mode='files'` の場合は `object_key_prefix` と `object_key_manifest` を必須
* `storage_mode='bundle'` の場合は `object_key_bundle` を必須（互換運用）

**index**

* `(user_id)` — RLS用
* `(project_id, created_at desc)`
* `(project_id, kind)`
* `(parent_id) WHERE parent_id IS NOT NULL` — 子要素検索用
* `(object_key_manifest) WHERE object_key_manifest IS NOT NULL`

---

### 9 > render_jobs（エクスポート/文字起こしなどジョブ管理）

Go主導の状態遷移をDBで追う。

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid not null` → `projects(id) ON DELETE CASCADE`
* `type job_type not null`
* `status job_status not null default 'queued'`
* `priority int not null default 0`
* `attempt int not null default 0`
* `max_attempts int not null default 3`
* `input jsonb not null default '{}'`（render設定、対象assetなど）
* `locked_by text null`（worker id）
* `locked_at timestamptz null`
* `next_run_at timestamptz not null default now()`（再実行可能時刻。バックオフ制御用）
* `started_at timestamptz null`
* `finished_at timestamptz null`
* `error_code text null`（エラーコード。例: `ERR_TRANSIENT_NETWORK`）
* `error text null`（エラー詳細メッセージ）
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**constraints**

* `attempt >= 0`
* `attempt <= max_attempts`
* `max_attempts > 0`
* `next_run_at >= created_at`
* `started_at IS NULL OR started_at >= created_at`
* `finished_at IS NULL OR (started_at IS NOT NULL AND finished_at >= started_at)`
* `error_code IS NULL OR error_code ~ '^ERR_[A-Z]+_[A-Z_]+$'`（エラーコード形式検証）

**index（重要）**

* `(user_id)` — RLS用
* `(status, priority DESC, next_run_at ASC) WHERE status = 'queued' AND next_run_at <= now()` — キュー取り出し最適化（部分インデックス）
* `(project_id, created_at desc)`
* `(user_id, status)`
* `(locked_at) WHERE status = 'running' AND locked_at IS NOT NULL` — stale lock検出用
* `(status) WHERE status = 'dlq'` — DLQ 一覧取得用

**備考**

* DBの `queued` を source of truth にすると復旧が楽。
* `next_run_at` によりバックオフをSQLで判定可能。プロセス再起動時も状態が失われない。

**エラーコード体系**

```
ERR_TRANSIENT_NETWORK      # ネットワークタイムアウト
ERR_TRANSIENT_DB           # DB 接続エラー
ERR_TRANSIENT_VAST         # Vast.ai 一時障害
ERR_TRANSIENT_MINIO        # MinIO 一時障害

ERR_PERMANENT_INPUT        # 入力不正（バリデーション失敗）
ERR_PERMANENT_NOT_FOUND    # リソース不存在
ERR_PERMANENT_AUTH         # 認証/認可エラー
ERR_PERMANENT_VALIDATION   # 生成コードの検証失敗

ERR_RESOURCE_OOM           # メモリ不足
ERR_RESOURCE_DISK          # ディスク容量不足
ERR_RESOURCE_GPU           # GPU 不足/タイムアウト
ERR_RESOURCE_QUOTA         # API レート制限
```

**DLQ 移行ルール**

* `ERR_PERMANENT_*` → 即時 `dlq` に遷移（リトライしない）
* `ERR_TRANSIENT_*` / `ERR_RESOURCE_*` → `attempt >= max_attempts` で `dlq` に遷移
* `cancelled` は DLQ ではなく終端状態として分離
* DLQ からの復帰は手動のみ（`dlq -> queued`、API/管理操作経由）

---

### 10 > render_outputs（生成物）

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid not null` → `projects(id) ON DELETE CASCADE`
* `job_id uuid not null` → `render_jobs(id) ON DELETE CASCADE`
* `kind output_kind not null`
* `object_key text not null`
* `bytes bigint not null`
* `duration_ms int null`
* `created_at timestamptz not null default now()`

**constraints**

* `bytes >= 0`
* `duration_ms IS NULL OR duration_ms >= 0`

**index**

* `(user_id)` — RLS用
* `(job_id)`
* `(project_id, created_at desc)`

---

### 11 > preference_profiles（嗜好メモリ）

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `scope preference_scope not null`
* `project_id uuid null` → `projects(id) ON DELETE CASCADE`
* `title text not null`（箇条書きの1行）
* `content text not null`（詳細。短文でもOK）
* `tags text[] not null default '{}'`（UIフィルタ用）
* `key text null`（構造化キー。例：subtitle.font_family / editing.pace）
* `value jsonb null`（構造化値。例："Noto Sans JP" / { "pace": "fast" }）
* `weight real not null default 1.0`（強さ/優先度）
* `source preference_source not null`
* `evidence jsonb not null default '{}'`（会話IDや操作履歴など）
* `is_deleted boolean not null default false`
* `deleted_at timestamptz null`
* `created_at timestamptz not null default now()`
* `updated_at timestamptz not null default now()`

**constraints**

* `weight > 0`
* `(scope = 'user' AND project_id IS NULL) OR (scope = 'project' AND project_id IS NOT NULL)`
* `deleted_at IS NULL OR deleted_at > created_at`

**index**

* `(user_id)` — RLS用
* `(user_id, scope)`
* `(project_id) WHERE project_id IS NOT NULL`
* `(user_id, is_deleted) WHERE is_deleted = false` — アクティブレコード用

---

### 12 > usage_events（課金/使用量・監査の素）

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `project_id uuid null` → `projects(id) ON DELETE SET NULL`
* `type usage_type not null`
* `amount bigint not null`
* `meta jsonb not null default '{}'`
* `platform platform not null`
* `created_at timestamptz not null default now()`

**constraints**

* `amount >= 0`

**index**

* `(user_id)` — RLS用
* `(user_id, created_at desc)`
* `(user_id, type, created_at desc)`
* `USING BRIN (created_at)` — 時系列データ用（B-treeより100倍小さい）

---

### 13 > audit_logs（重要操作の監査）

* `id uuid pk default gen_random_uuid()`
* `user_id uuid not null` → `auth.users(id) ON DELETE CASCADE`
* `actor actor_type not null`
* `action text not null`
* `entity_table text not null`
* `entity_id uuid not null`
* `diff jsonb not null default '{}'`
* `ip_address inet null`
* `user_agent text null`
* `request_id uuid null`
* `created_at timestamptz not null default now()`

**index**

* `(user_id)` — RLS用
* `(user_id, created_at desc)`
* `(entity_table, entity_id)`
* `USING BRIN (created_at)` — 時系列データ用

**RLS（特殊）**

* INSERT: `user_id = (SELECT auth.uid())` — ユーザーはログ追加のみ可
* SELECT/UPDATE/DELETE: なし（ユーザーは自身のログを変更・削除不可、管理者はservice roleで参照）

---

## RLS

**キャッシュパターンを使用**（`auth.uid()` を毎行呼び出さない）

```sql
-- 基本テンプレート
CREATE POLICY tablename_select ON tablename
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY tablename_insert ON tablename
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY tablename_update ON tablename
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY tablename_delete ON tablename
  FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));
```

**例外**

* Go/Pythonワーカーは **service role** で実行し、RLSを迂回して `render_jobs` や `assets.status` を更新する。
* もし worker を anon/auth で叩くなら、`rpc`（SECURITY DEFINER）に寄せるが、初期は service role が現実的。
* `audit_logs` はINSERTのみ許可、SELECT/UPDATE/DELETEはservice role専用。
* `email_verifications` は service role のみ利用（RLS不要/非公開）。

---

## FK制約定義例

```sql
-- projects
ALTER TABLE projects ADD CONSTRAINT projects_user_fk
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE projects ADD CONSTRAINT projects_source_asset_fk
  FOREIGN KEY (source_asset_id) REFERENCES assets(id) ON DELETE SET NULL;

-- assets
ALTER TABLE assets ADD CONSTRAINT assets_user_fk
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE assets ADD CONSTRAINT assets_project_fk
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;

-- transcripts
ALTER TABLE transcripts ADD CONSTRAINT transcripts_user_fk
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE transcripts ADD CONSTRAINT transcripts_project_fk
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
ALTER TABLE transcripts ADD CONSTRAINT transcripts_asset_fk
  FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE;

-- 他テーブルも同様に定義
```

---

## 作る順

1. `profiles`
2. `email_verifications`
3. `projects`
4. `assets`
5. `render_jobs`
6. `render_outputs`
7. `transcripts` → `subtitle_segments`
8. `code_artifacts` → `edit_plans`
9. `preference_profiles`
10. `usage_events` / `audit_logs`
