# 50. 運用補強 — secrets/env 棚卸し / DB migration rollback

**上位**: [00-overview.md](00-overview.md)
**対象タスク**: T-36 / T-37
**スコープ**: 運用前提を満たすための基盤整備。M2 内で**ドキュメント整備が主**、コード変更は最小。

---

## 0. このドキュメントが扱う範囲

| ID | 内容 | 主な触れ先 |
|----|------|-----------|
| T-36 | LLM / ASR / Supabase / MinIO / Redis 周辺の secrets / env 変数を一覧化、漏洩検知方針とローテーション手順を整理 | `docs/operations/secrets.md` (新規) |
| T-37 | 既存 31 migration の rollback 手順を整備、新規 migration に `down` スクリプト or 復元手順を必須化 | `supabase/migrations/down/` (新規) + `docs/operations/migration-rollback.md` (新規) |

`.env` ファイル自体は**ユーザー管理領域** (`[[reference_env-permission]]`) のため Claude は直接編集しない。本ドキュメントは `.env.example` の整理 + 運用 docs の追加のみ扱う。

---

## 1. 現状

### 1.1 `.env.example` の現状

#### backend/.env.example (Go)
```
DATABASE_URL, MINIO_*, GO_SERVICE_TOKEN, SUPABASE_JWT_SECRET, REDIS_*,
ENV, LOG_LEVEL, API_PORT, CONCURRENCY, SHUTDOWN_TIMEOUT_SECONDS,
LLM_CHAT_ENDPOINT/MODEL, LLM_CODE_ENDPOINT/MODEL/API_KEY
```

#### frontend/.env.example (Next.js)
```
NEXT_PUBLIC_APP_URL, RESEND_API_KEY,
GITHUB_CLIENT_ID/SECRET, GOOGLE_CLIENT_ID/SECRET,
NEXT_PUBLIC_SUPABASE_URL/ANON_KEY, SUPABASE_PUBLISHABLE_KEY/SECRET_KEY/SERVICE_ROLE_KEY,
DATABASE_URL, MINIO_*, E2E_EMAIL/PASSWORD, GO_BACKEND_URL, GO_SERVICE_TOKEN
```

#### worker/.env.example (Python)
```
MISTRAL_API_KEY, GOOGLE_APPLICATION_CREDENTIALS, REDIS_PASSWORD,
MINIO_*, HF_TOKEN
```

### 1.2 Migration の現状

- 計 31 ファイル (`00001_*.sql` 〜 `00031_*.sql`)
- すべて UP 方向のみ。`down` スクリプトなし
- ロールバック手順のドキュメントも存在しない
- 既に dry-run できないとデプロイ後のリカバリ手段がない

### 1.3 重要な発見

#### 発見 1: secrets が 3 リポジトリ (frontend / backend / worker) に分散

- `MINIO_*` は **3 リポジトリ全部**で定義
- `DATABASE_URL` は **frontend / backend** で重複定義
- `GO_SERVICE_TOKEN` は **frontend / backend** で同じ値が必要
- `REDIS_PASSWORD` は **backend / worker** で同じ値が必要

**漏洩検知 / ローテーション**は重複した値を**1 箇所**で管理するのではなく、**各 .env ファイルで個別に揃える運用**になっている。これは T-36 で「ローテーション手順」に **「3 ファイル同時更新」を明記する**ことで担保する。

#### 発見 2: secrets の分類が明示されていない

「公開可能 (NEXT_PUBLIC_*)」「サーバ秘匿」「ローカル開発用」「本番必須」の区別が `.env.example` の構造から読み取れない。T-36 ではこれを docs 側で明示する。

#### 発見 3: ENUM 拡張 migration は rollback が複雑

PostgreSQL の `ALTER TYPE ... ADD VALUE` は **rollback できない** (`DROP VALUE` 構文がない)。20-observability.md §4.2.3 で議論した `asr_seconds` 追加案を採用する場合、rollback は「テーブル DROP + 型 DROP + 型 CREATE + テーブル CREATE」の手動シーケンスになる。

→ T-37 で「ENUM 拡張は基本回避、必要な場合は手動手順を文書化」を方針に。

---

## 2. T-36: secrets / env 管理棚卸し

### 2.1 ゴール

`docs/operations/secrets.md` (新規) を作成し、以下を含める:

1. 全 secrets / env 変数の **一覧表**
2. 各変数の **分類** (本番必須 / 開発のみ / 公開可 / サーバ秘匿)
3. **ローテーション手順** (鍵タイプ別)
4. **漏洩時の対応手順** (immediate revoke + replace)
5. **漏洩検知方針** (Git Secrets / pre-commit hook の推奨)

### 2.2 全 secrets 一覧表 (棚卸し結果)

#### 2.2.1 LLM / AI 関連

| 変数名 | 用途 | レイヤー | 分類 | rotation 推奨 |
|--------|------|---------|------|-------|
| `LLM_CODE_API_KEY` | Gemini API (コード生成) | backend | サーバ秘匿 / 本番必須 | 180 日 |
| `MISTRAL_API_KEY` | Voxtral (ASR) | backend / worker | サーバ秘匿 / 本番必須 | 180 日 |
| `HF_TOKEN` | Hugging Face モデル DL | worker | サーバ秘匿 / 開発+本番 | 漏洩時のみ |
| `LLM_CHAT_ENDPOINT` / `LLM_CHAT_MODEL` | チャット LLM (Ollama or 外部) | backend | 公開可 | rotation 不要 |
| `GOOGLE_APPLICATION_CREDENTIALS` | Chirp 3 (ASR 候補、M3) | worker | サーバ秘匿 / 本番必須 | 鍵ファイル更新時 |

#### 2.2.2 Supabase / DB

| 変数名 | 用途 | レイヤー | 分類 | rotation 推奨 |
|--------|------|---------|------|-------|
| `DATABASE_URL` | Postgres 直接接続 | backend / frontend | サーバ秘匿 / 本番必須 | 180 日 |
| `SUPABASE_JWT_SECRET` | JWT 検証 | backend | サーバ秘匿 / 本番必須 | **漏洩時即時** |
| `SUPABASE_SERVICE_ROLE_KEY` | RLS バイパス | frontend (server-only) | **最高機密** | **漏洩時即時** |
| `SUPABASE_SECRET_KEY` | (旧名 / 用途要確認) | frontend | サーバ秘匿 | 180 日 |
| `SUPABASE_PUBLISHABLE_KEY` | (旧名 / 用途要確認) | frontend | サーバ秘匿 | 180 日 |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase エンドポイント | frontend | **公開可** | rotation 不要 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | クライアント Anon キー | frontend | **公開可** (RLS で守る) | rotation 不要 |

#### 2.2.3 MinIO / Storage

| 変数名 | 用途 | レイヤー | 分類 | rotation 推奨 |
|--------|------|---------|------|-------|
| `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` | S3 互換認証 | frontend / backend / worker | サーバ秘匿 / 本番必須 | 180 日 |
| `MINIO_ENDPOINT` / `MINIO_BUCKET` / `MINIO_REGION` | 接続情報 | 全レイヤー | 公開可 | rotation 不要 |
| `MINIO_PUBLIC_URL` | クライアント DL 用 | frontend | **公開可** | rotation 不要 |

#### 2.2.4 Redis / キュー

| 変数名 | 用途 | レイヤー | 分類 | rotation 推奨 |
|--------|------|---------|------|-------|
| `REDIS_HOST` / `REDIS_PORT` / `REDIS_DB` | 接続情報 | backend / worker | 公開可 | rotation 不要 |
| `REDIS_PASSWORD` | Redis 認証 | backend / worker / **frontend (T-18 後)** | サーバ秘匿 / 本番必須 | 180 日 |

#### 2.2.5 認証 / OAuth

| 変数名 | 用途 | レイヤー | 分類 | rotation 推奨 |
|--------|------|---------|------|-------|
| `GO_SERVICE_TOKEN` | Next.js → Go bridge | frontend / backend | サーバ秘匿 / 本番必須 | 180 日 |
| `GITHUB_CLIENT_ID` | OAuth | frontend | 公開可 | プロバイダ要求時 |
| `GITHUB_CLIENT_SECRET` | OAuth | frontend | サーバ秘匿 / 本番必須 | プロバイダ要求時 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | OAuth | frontend | 同上 | 同上 |

#### 2.2.6 メール

| 変数名 | 用途 | レイヤー | 分類 | rotation 推奨 |
|--------|------|---------|------|-------|
| `RESEND_API_KEY` | メール送信 | frontend | サーバ秘匿 / 本番必須 | 180 日 |

#### 2.2.7 開発 / E2E

| 変数名 | 用途 | レイヤー | 分類 | rotation 推奨 |
|--------|------|---------|------|-------|
| `E2E_EMAIL` / `E2E_PASSWORD` | Playwright テスト用 | frontend | **開発のみ** | rotation 不要 |
| `ENV` / `LOG_LEVEL` | 環境フラグ | backend | 公開可 | 不要 |
| `NEXT_PUBLIC_APP_URL` | URL 自己参照 | frontend | 公開可 | 不要 |

### 2.3 ローテーション手順 (デフォルト案)

#### 通常ローテーション (180 日)
1. プロバイダ側で**新キーを生成**
2. **新旧両キーが有効な状態**で `.env` を更新 (3 リポジトリ同時)
3. 全インスタンス (backend / worker / frontend) を順次再起動
4. ヘルスチェック (新キーで API リクエスト成功) を確認
5. プロバイダ側で**旧キーを失効**

#### 漏洩時即時ローテーション (`SUPABASE_JWT_SECRET` / `SUPABASE_SERVICE_ROLE_KEY` / `LLM_CODE_API_KEY` 等)
1. プロバイダ側で**旧キーを即時失効** (まず止血)
2. 新キーを生成
3. `.env` を 3 リポジトリ同時更新
4. 全インスタンスを再起動 (短時間ダウンタイム許容)
5. `audit_logs` で漏洩期間中のアクセスを調査 (T-16b で書き込まれている前提)

### 2.4 漏洩検知方針

- **Git Secrets** (`git-secrets`) または **gitleaks** を pre-commit hook で導入推奨
- 既存リポジトリの履歴スキャン (1 回) を実施
- `.env.example` には **placeholder のみ** (実値を絶対書かない、現状も遵守済み)
- 公開リポジトリの場合は GitHub Secret Scanning を有効化

### 2.5 docs/operations/secrets.md の構成案

```markdown
# Secrets / Env 管理

## 1. 全 secrets 一覧 (§2.2 をそのまま転記)
## 2. 分類定義 (本番必須 / サーバ秘匿 / 公開可 / 開発のみ)
## 3. ローテーション手順 (§2.3)
## 4. 漏洩時対応手順 (§2.3 漏洩時即時)
## 5. 漏洩検知 (§2.4)
## 6. 各 .env.example の置き場所
## 7. 注意事項
   - SUPABASE_PUBLISHABLE_KEY / SUPABASE_SECRET_KEY の用途を確定する (現状不明)
```

### 2.6 完了条件 (T-36)

- [ ] `docs/operations/secrets.md` が存在し全 secrets が網羅されている
- [ ] 各 secret に「分類 / レイヤー / rotation 頻度」が記載
- [ ] ローテーション手順が文書化
- [ ] 漏洩時手順が文書化
- [ ] **`SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY` の用途確定** (現状コードを読むまで不明)
- [ ] (任意) Git Secrets / gitleaks の導入手順を併記

---

## 3. T-37: DB migration rollback 手順

### 3.1 ゴール

1. 既存 31 migration の rollback 手順を整備
2. 新規 migration に **`down` スクリプト or 復元手順** を必須化
3. dry-run を 1 回実行できる状態にする

### 3.2 既存 migration の分類

| 分類 | 件数 | rollback 難易度 | 対象 |
|------|------|----------------|------|
| Pure CREATE TABLE | 約 12 | 低 (`DROP TABLE`) | 00002, 00003, 00004, 00005, 00006, ... |
| CREATE TYPE (ENUM) | 1 | 中 (依存解消が必要) | 00001 |
| ALTER TABLE ADD COLUMN | 約 8 | 低 (`DROP COLUMN`) | 00013, 00014, ... |
| ALTER TABLE DROP COLUMN | 約 3 | **高** (データ消失) | 00017, 00018, 00020 |
| Data backfill | 約 2 | **高** (元データ不明) | 00025 |
| TRIGGER / FUNCTION | 約 4 | 中 (DROP TRIGGER / FUNCTION) | 00021, 00024, 00027, 00031 |
| RLS POLICY | 散在 | 中 (DROP POLICY) | 各テーブル migration 内 |

### 3.3 既存 migration の整備方針

#### 案 A: 全 migration に対応する `down/` を作る (重い)
31 ファイル分の down を網羅的に書くのは現実的でない。

#### 案 B: 「直近 N 件」と「過去含む復元手順書」を併用 (推奨)
- 直近 5 件 (00027 〜 00031) に対しては **個別 down スクリプト** を作る
- それより古い migration は **復元手順書** (例: 「破壊された場合のリストア手順」) を 1 本書く
- 新規 migration は **必ず down 付き** で書く運用 (M2 以降)

#### 案 C: バックアップ前提でロールバック手順を全 migration 共通化 (M3 連動)
- T-28 (バックアップ手順策定 / MinIO / Supabase) が M3 にある
- 個別 down ではなく **「PITR (point-in-time-recovery) + データ修正」を共通手順** とする
- M2 ではバックアップ手順が無いので採用できない

**M2 では案 B を採用。**

### 3.4 ディレクトリ配置

```
supabase/migrations/
├── 00001_enums_and_triggers.sql
├── ...
├── 00031_email_verifications_auto_cleanup.sql
└── down/                                  ← 新規
    ├── 00027_chat_messages_delete_trigger.down.sql
    ├── 00028_audit_usage_preserve_on_user_delete.down.sql
    ├── 00029_chat_messages_completed_content_check.down.sql
    ├── 00030_handle_new_user_unique_violation.down.sql
    └── 00031_email_verifications_auto_cleanup.down.sql
```

### 3.5 down スクリプトのテンプレート

```sql
-- Down migration: 00031_email_verifications_auto_cleanup
-- Rolls back: 自動クリーンアップトリガーの削除

BEGIN;

-- 1. トリガー削除
DROP TRIGGER IF EXISTS email_verifications_auto_cleanup ON email_verifications;

-- 2. 関数削除
DROP FUNCTION IF EXISTS cleanup_expired_email_verifications();

-- 3. 検証
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'email_verifications_auto_cleanup'
  ) THEN
    RAISE EXCEPTION 'rollback failed: trigger still exists';
  END IF;
END $$;

COMMIT;
```

### 3.6 復元手順書 (`docs/operations/migration-rollback.md`)

```markdown
# Migration Rollback / 復元手順

## 1. 直近 5 migration の rollback (個別 down あり)
   - 00027〜00031 は `supabase/migrations/down/` を実行

## 2. それより古い migration の rollback
   ### 2.1 Pure CREATE TABLE
   - `DROP TABLE <name> CASCADE;` で削除可能
   - 依存制約に注意 (FK 経由で他テーブルにも影響)

   ### 2.2 ALTER TABLE DROP COLUMN (00017 / 00018 / 00020)
   - 削除されたカラムを復元したい場合は**バックアップから復旧** (T-28, M3)
   - M2 段階では「データ消失リスクを許容」と明記

   ### 2.3 Data backfill (00025)
   - 元データが残っていない場合は再 backfill 不可
   - **PITR 前提**

## 3. 新規 migration の規約
   - すべての新規 migration には対応する `down/<filename>.down.sql` を必須化
   - ENUM 拡張は基本回避 (`ALTER TYPE ... ADD VALUE` が rollback 不可)
   - Data migration は **元データの保持期間 N 日** を明記

## 4. dry-run 実行手順
   1. ローカル Postgres でテスト用 DB を作成
   2. 全 UP migration を順次適用 (`supabase migration up`)
   3. **直近 5 件の down を順次適用** (`psql ... -f down/00031...`)
   4. スキーマが期待通りに巻き戻ったか確認
```

### 3.7 完了条件 (T-37)

- [ ] `supabase/migrations/down/` に直近 5 件分の down が存在
- [ ] 各 down が **BEGIN/COMMIT** で包まれ、検証 SQL を含む
- [ ] `docs/operations/migration-rollback.md` が存在
- [ ] dry-run が 1 回実行され、巻き戻し成功を確認した記録が docs にある
- [ ] 新規 migration 規約 (down 必須 / ENUM 拡張回避) が docs に明記
- [ ] M2 内で発生する新規 migration (もしあれば) に down 付き

### 3.8 ENUM 拡張に関する補足 (20-observability §4.2.3 連動)

`asr_seconds` を `usage_type` ENUM に追加する案 (20-observability §4.2.3 案 B) を採用する場合:

```sql
-- UP
ALTER TYPE usage_type ADD VALUE 'asr_seconds';

-- DOWN (PostgreSQL は ADD VALUE を直接 rollback 不可)
-- 手動手順:
--   1. usage_events のうち type='asr_seconds' をバックアップ
--   2. usage_events を DROP CASCADE
--   3. usage_type ENUM を DROP
--   4. usage_type を 'asr_seconds' なしで CREATE
--   5. usage_events を CREATE (元のスキーマで)
--   6. バックアップを type='llm_tokens' に変換して再投入
```

これだけ手間がかかるため **20-observability §4.2.3 では推奨案 A (`llm_tokens` に統合) を採用** している。

---

## 4. 着手順序

T-36 と T-37 は完全に独立。M2 のどのタイミングでも着手可能。

### 4.1 推奨着手順

- **M2 序盤** (Phase 9 着手前): T-36 を着手 (secrets の見える化が早期にあると安心)
- **M2 中盤**: T-37 を着手 (新規 migration 規約を整備してから、M2 で migration が発生したら遵守)

### 4.2 並列可能性

T-36 / T-37 と他のストリームは完全独立。1 人で進めるなら他タスクの隙間時間に消化。

---

## 5. M2 内 運用補強 完了条件 (チェックリスト)

00-overview.md §5.4 と同じ:

- [ ] `docs/operations/secrets.md` が存在し全 secrets と rotation 手順が記載
- [ ] 各 migration に対応する down スクリプト (直近 5 件) または復元手順 (それ以前) が存在
- [ ] dry-run が 1 回実行済み

---

## 6. リスク

| リスク | 対策 |
|--------|------|
| `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY` の用途が確定しない | T-36 着手時にコード grep で参照箇所を特定し、docs に確定記載 |
| 3 リポジトリの `.env` 同期忘れ | secrets.md にチェックリストを置く + ローテーション手順で「3 ファイル同時更新」を明示 |
| 既存 migration の down がフィットせずデータ破損 | 直近 5 件に絞ることでテストカバレッジを確保。それ以前は明示的に「PITR 前提」と書く |
| 新規 migration 規約が遵守されない | PR テンプレートに「migration 追加なら down 必須」のチェックを追加 (T-37 完了条件外、M3 で運用) |
| ENUM 拡張 migration を後で書く | 20-observability §4.2.3 推奨案 A で回避済み。新規 ENUM は基本作らない |
| `.env.example` 改訂は Claude が触れない | `[[reference_env-permission]]` に従い、変更が必要な場合は明示的にユーザー依頼 |

---

## 7. 改訂履歴

- 2026-05-14: 初版作成
