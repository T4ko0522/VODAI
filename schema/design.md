## 設計方針
* `auth.users` を正にして、アプリ側は `profiles`（=ユーザー拡張）を持つ
* 全テーブルに `user_id` を置き、RLSは `user_id` で分離
* 「一覧系」は `project_id` に集約して探索しやすく（`user_id`, `project_id` 複合index）
* ジョブやAI処理は 状態遷移が重要なので、`status` と `attempt` と `locked_at` を用意
* 生成物/素材は minioのobject key をDBに保存（minioの実体はDBに入れない）

## コアER
* `profiles (1)` ── `projects (N)`
* `projects (1)` ── `assets (N)`
* `assets (1)` ── `transcripts (0..1)` ── `subtitle_segments (N)`
* `projects (1)` ── `code_artifacts (N)` / `edit_plans (1)`
* `projects (1)` ── `render_jobs (N)` ── `render_outputs (0..N)`
* `profiles (1)` ── `preference_profiles (1..N)`（粒度を `user` / `project` にできる）

## ENUM
`asset_type`: `video | audio | image`
`asset_status`: `uploaded | processing | ready | failed`
`job_type`: `render | transcribe | plan | codegen`
`job_status`: `queued | running | uploading | done | failed | cancel_requested | cancelled`
`code_kind`: `preset | generated | manual`
`artifact_format`: `tsx | json | md | zip`
`platform`: `web | api | worker`

### 1 > profiles（ユーザー拡張）

* `id uuid pk`（= auth.users.id）
* `display_name text`
* `avatar_url text`
* `plan text`（`free|pro|...` まずは text）
* `created_at timestamptz`
* `updated_at timestamptz`

**RLS**: `id = auth.uid()` のみ read/write

---

### 2 > projects（動画編集プロジェクト）

* `id uuid pk`
* `user_id uuid not null`（→ auth.users）
* `title text not null`
* `description text`
* `status text`（例: `active|archived`）
* `source_asset_id uuid null`（代表素材があるなら）
* `created_at / updated_at`
* `deleted_at timestamptz null`（ソフトデリート）

**index**

* `(user_id, created_at desc)`
* `(user_id, status)`

---

### 3 > assets（素材：video/audio/image）

minioのキー設計が明確なので、DBには **キーとメタ**を置きます。

* `id uuid pk`
* `user_id uuid not null`
* `project_id uuid not null`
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
* `created_at / updated_at`
* `deleted_at timestamptz null`

**constraints**

* `bytes >= 0`
* `duration_ms >= 0`（null許可）

**index**

* `(project_id, created_at desc)`
* `(user_id, project_id)`

---

### 4 > transcripts（Whisper結果）

* `id uuid pk`
* `user_id uuid not null`
* `project_id uuid not null`
* `asset_id uuid not null unique`
* `format text not null default 'srt' check (format = 'srt')`
* `language text null`（`ja|en|...`）
* `srt_object_key text null`
* `srt_bytes bigint not null`
* `model text null`（`whisper-large-v3`等）
* `created_at / updated_at`

**index**

* `(project_id)`
* `(asset_id)`

---

### 5 > subtitle_segments（字幕セグメント）

* `id uuid pk`
* `user_id uuid not null`
* `project_id uuid not null`
* `asset_id uuid not null`
* `transcript_id uuid not null`
* `idx int not null`（順序）
* `start_ms int not null`
* `end_ms int not null`
* `text text not null`
* `confidence real null`
* `created_at / updated_at`

**constraints**

* `idx >= 0`
* `start_ms >= 0`
* `end_ms > start_ms`

**unique**

* `(transcript_id, idx)` unique

**index**

* `(asset_id, start_ms)`
* `(project_id, asset_id)`

---

### 6 > edit_plans（「現在の編集状態」）

* `id uuid pk`
* `user_id uuid not null`
* `project_id uuid not null unique`（1 project : 1 edit_plan）
* `active_code_artifact_id uuid null`
* `active_preset_artifact_id uuid null`
* `active_subtitle_srt_key text null`
* `config jsonb not null default '{}'`（字幕ON/OFFなど軽い状態）
* `created_at / updated_at`
* `is_active boolean not null default true`

**index**

* `(project_id, is_active)`

---

### 7 > code_artifacts（Remotion Reactコード/プリセット/差分）

DBにTSX本文を入れるかは悩みどころですが、初期は入れて良いです（後でminioに移してもよい）。

* `id uuid pk`
* `user_id uuid not null`
* `project_id uuid not null`
* `kind code_kind not null`
* `format artifact_format not null`
* `title text`
* `object_key text null`（bundle.zipなど）
* `bytes bigint not null`
* `etag text null`
* `sha256 text null`
* `source text null`（`llm:claude` / `manual`）
* `parent_id uuid null`
* `created_at / updated_at`

**index**

* `(project_id, created_at desc)`
* `(project_id, kind)`

---

### 8 > render_jobs（エクスポート/文字起こしなどジョブ管理）

Go主導の状態遷移をDBで追う。

* `id uuid pk`
* `user_id uuid not null`
* `project_id uuid not null`
* `type job_type not null`
* `status job_status not null default 'queued'`
* `priority int not null default 0`
* `attempt int not null default 0`
* `max_attempts int not null default 3`
* `input jsonb not null default '{}'`（render設定、対象assetなど）
* `locked_by text null`（worker id）
* `locked_at timestamptz null`
* `started_at timestamptz null`
* `finished_at timestamptz null`
* `error text null`
* `created_at / updated_at`

**index（重要）**

* `((status), priority desc, created_at asc)` ※取り出し最適化
* `(project_id, created_at desc)`
* `(user_id, status)`

**備考**

* Redisキューが主でも、DBの `queued` を source of truth にすると復旧が楽。

---

### 9 > render_outputs（生成物）

* `id uuid pk`
* `user_id uuid not null`
* `project_id uuid not null`
* `job_id uuid not null`
* `kind text not null`（`mp4|thumbnail|logs`）
* `object_key text not null`
* `bytes bigint`
* `duration_ms int null`
* `created_at`

**index**

* `(job_id)`
* `(project_id, created_at desc)`

---

### 10 > preference_profiles（嗜好メモリ）

* `id uuid pk`
* `user_id uuid not null`
* `scope text not null`（`user|project`）
* `project_id uuid null`（scope='project' のとき必須）
* `title text not null`（箇条書きの1行）
* `content text not null`（詳細。短文でもOK）
* `tags text[] not null default '{}'`（UIフィルタ用）
* `key text null`（構造化キー。例：subtitle.font_family / editing.pace）
* `value jsonb null`（構造化値。例："Noto Sans JP" / { "pace": "fast" }）
* `weight real not null default 1.0`（強さ/優先度）
* `source text not null`（`chat|accept_reject|manual|system`）
* `evidence jsonb not null default '{}'`（会話IDや操作履歴など）
* `is_deleted boolean not null default false`
* `deleted_at timestamptz null`
* `created_at / updated_at`

**constraints**

* `scope` は `('user','project')`
* `scope='project'` の場合 `project_id IS NOT NULL`
* `weight > 0`（0〜でも良いが、まずは正で）

---

### 11 > usage_events（課金/使用量・監査の素）

* `id uuid pk`
* `user_id uuid not null`
* `project_id uuid null`
* `type text not null`（`llm_tokens|render_seconds|storage_bytes|egress_bytes`）
* `amount bigint not null`
* `meta jsonb not null default '{}'`
* `platform platform not null`
* `created_at timestamptz not null`

**index**

* `(user_id, created_at desc)`
* `(user_id, type, created_at desc)`

---

### 12 > audit_logs（重要操作の監査）

* `id uuid pk`
* `user_id uuid not null`
* `actor text not null`（`user|system|worker`）
* `action text not null`
* `entity_table text not null`
* `entity_id uuid not null`
* `diff jsonb not null default '{}'`
* `created_at`

---

## RLS

* `SELECT`: `user_id = auth.uid()`
* `INSERT`: `user_id = auth.uid()` を強制（`WITH CHECK`）
* `UPDATE/DELETE`: `user_id = auth.uid()`

**例外**

* Go/Pythonワーカーは **service role** で実行し、RLSを迂回して `render_jobs` や `assets.status` を更新する。
* もし worker を anon/auth で叩くなら、`rpc`（SECURITY DEFINER）に寄せるが、初期は service role が現実的。

---

## 作る順（

1. `profiles`
2. `projects`
3. `assets`
4. `render_jobs`
5. `render_outputs`
6. `transcripts` → `subtitle_segments`
7. `code_artifacts` → `edit_plans`
8. `preference_profiles`
9. `usage_events` / `audit_logs`
