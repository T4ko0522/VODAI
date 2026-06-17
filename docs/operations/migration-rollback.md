# Migration Rollback / 復元手順

**上位計画**: [docs/design/m2/50-ops.md](../design/m2/50-ops.md) (T-37)
**採用方針**: 案 B（直近 5 件 = `00027`〜`00031` に個別 down スクリプト、それ以前は復元手順書 + バックアップ前提）。

`supabase/migrations/` は `00001`〜`00031` の **UP 方向のみ** 31 ファイルで構成され、down スクリプトは存在しなかった。本タスクで `supabase/migrations/down/` を新設し、直近 5 件の down を追加した。

---

## 1. 直近 5 migration の rollback（個別 down あり）

`supabase/migrations/down/` に以下を配置済み。**適用順は番号の降順**（新しいものから戻す）。

| 対象 UP | down スクリプト | 巻き戻し内容 | 破壊性 |
|---------|----------------|-------------|--------|
| `00027_chat_messages_delete_trigger` | `00027_chat_messages_delete_trigger.down.sql` | `chat_messages` AFTER DELETE トリガー + 同期関数を DROP | 非破壊（カウンタ整合が再びズレ得る） |
| `00028_audit_usage_preserve_on_user_delete` | `00028_audit_usage_preserve_on_user_delete.down.sql` | `usage_events` / `audit_logs` の user_id FK を `SET NULL` → `CASCADE`、NOT NULL を復元 | **破壊的**（NULL 孤児があると失敗 / 退会レコードが CASCADE 削除され得る） |
| `00029_chat_messages_completed_content_check` | `00029_chat_messages_completed_content_check.down.sql` | `chat_messages_completed_content_check` CHECK 制約を DROP | 非破壊（DB 層の防御が外れる） |
| `00030_handle_new_user_unique_violation` | `00030_handle_new_user_unique_violation.down.sql` | `handle_new_user()` を 00002 の元定義（リトライなし）へ `CREATE OR REPLACE` | 非破壊 |
| `00031_email_verifications_auto_cleanup` | `00031_email_verifications_auto_cleanup.down.sql` | `cleanup-expired-email-verifications` pg_cron ジョブを unschedule（拡張は残す） | 非破壊 |

各 down スクリプトは `BEGIN; ... COMMIT;` で囲み、末尾に巻き戻し結果の **検証 SQL**（対象オブジェクトが消えたか）を含む。`00028` のみ事前チェックで NULL 孤児レコードを検出して中断する。

---

## 2. それより古い migration（00001〜00026）の rollback

個別 down は用意しない。分類ごとに以下の方針で対応する。

### 2.1 Pure CREATE TABLE（00002〜00012 等）

- `DROP TABLE <name> CASCADE;` で削除可能。
- FK 依存に注意（CASCADE で他テーブルの参照が連鎖削除され得る）。
- 戻す順は依存の逆順（子→親）。

### 2.2 ALTER TABLE ADD COLUMN（00013 / 00014 等）

- `ALTER TABLE <t> DROP COLUMN <c>;` で巻き戻し可能。
- 追加カラムにデータが入っていれば失われる。

### 2.3 ALTER TABLE DROP COLUMN（00017 / 00018 / 00020）

- **データ消失を伴うため down では復元不可。**
- 削除済みカラムを戻したい場合は **バックアップ / PITR からの復旧**（T-28, M3）が前提。
- M2 段階では「データ消失リスクを許容」と明記する。

### 2.4 Data backfill（00025）

- backfill された値の「元の状態」を migration からは復元できない。
- 巻き戻しが必要なら **PITR 前提**。

### 2.5 CREATE TYPE (ENUM)（00001）/ TRIGGER / FUNCTION / RLS POLICY

- ENUM は依存（カラム型）を解消してから `DROP TYPE`。
- TRIGGER / FUNCTION は `DROP TRIGGER` / `DROP FUNCTION`、POLICY は `DROP POLICY` で戻せる（中難易度）。

---

## 3. 新規 migration の規約（M2 以降）

- すべての新規 migration には対応する `down/<同名>.down.sql` を **必須**とする。
- down は `BEGIN; ... COMMIT;` で囲み、末尾に検証 SQL を入れる。
- 破壊的操作（DROP COLUMN / DROP TABLE / データ変換）は down 冒頭に **警告コメント**を書き、データ消失の可能性を明記する。
- **ENUM 拡張は基本回避**。`ALTER TYPE ... ADD VALUE` は PostgreSQL では直接 rollback できない（`DROP VALUE` 構文なし）。必要な場合は手動シーケンス（§5）を down に手順コメントとして残す。
- Data migration は **元データの保持期間 N 日**を migration コメントに明記する。
- PR レビューで「migration 追加なら down 添付」をチェックする（運用ルール）。

---

## 4. 適用手順

### 4.1 down の適用（psql）

番号の降順に、戻したい地点まで順に適用する。

```bash
# 例: 00031 → 00027 まで全て戻す場合（降順）
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/down/00031_email_verifications_auto_cleanup.down.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/down/00030_handle_new_user_unique_violation.down.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/down/00029_chat_messages_completed_content_check.down.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/down/00028_audit_usage_preserve_on_user_delete.down.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/down/00027_chat_messages_delete_trigger.down.sql
```

`-v ON_ERROR_STOP=1` により検証 SQL が失敗した場合はそのトランザクションがロールバックされ、コマンドが非 0 終了する。

### 4.2 Supabase CLI を併用する場合

`supabase migration` は down を直接管理しないため、down は上記のとおり psql で個別適用する。UP の再適用は `supabase migration up`（またはローカル `supabase db reset`）を利用する。

---

## 5. ENUM 拡張の手動 rollback（参考）

`ALTER TYPE <t> ADD VALUE 'x'` を巻き戻す手動シーケンス（直接 rollback 不可のため）。

```sql
-- 1. 対象 type を使うテーブルの該当行をバックアップ
-- 2. テーブルを DROP CASCADE
-- 3. ENUM 型を DROP
-- 4. 'x' を含まない形で型を再 CREATE
-- 5. テーブルを元スキーマで再 CREATE
-- 6. バックアップを既存値に変換して再投入
```

手間が大きいため、新規 ENUM 値の追加は原則避ける（20-observability §4.2.3 でも `llm_tokens` 統合案を採用してこれを回避済み）。

---

## 6. dry-run 実行手順

ローカルの使い捨て DB で巻き戻しを検証する。

1. ローカル Postgres にテスト用 DB を作成。
2. 全 UP migration を昇順で適用（`supabase db reset` または `psql -f` を 00001→00031 の順）。
3. **直近 5 件の down を降順で適用**（§4.1）。
4. スキーマが期待どおり巻き戻ったか確認（各 down 末尾の検証 SQL が PASS すること、トリガー / 制約 / FK 定義 / cron ジョブの状態）。
5. 結果を本ドキュメントの §7 に記録する。

### dry-run チェック観点

- `00027`: `pg_trigger` に `chat_messages_after_delete` が無い / `pg_proc` に同期関数が無い。
- `00028`: `usage_events` / `audit_logs` の user_id が NOT NULL かつ FK が `ON DELETE CASCADE`（NULL 孤児がある場合は中断することを確認）。
- `00029`: `pg_constraint` に `chat_messages_completed_content_check` が無い。
- `00030`: `handle_new_user()` が 00002 版（リトライループ無し）に戻っている。
- `00031`: `cron.job` に `cleanup-expired-email-verifications` が無い。

---

## 7. dry-run 実行記録

> **未実施**: 本タスクは worktree 上のドキュメント / down スクリプト作成のみで、稼働 DB への接続を伴わないため dry-run は未実行。
> down スクリプトは対応 UP との整合を目視確認済み（構文・対象オブジェクト名・FK 定義の一致）。
> 実 DB での dry-run は、ローカル Postgres を用意できる環境で §6 の手順に従い実施し、結果をここに追記すること（T-37 完了条件の「dry-run 1 回実行」を満たすため）。

| 実行日 | 環境 | 結果 | 備考 |
|--------|------|------|------|
| (未実施) | - | - | §6 に従い実施予定 |

---

## 8. 注意点まとめ

- down は **番号降順**で適用する（依存の逆順）。
- `00028` の down は **破壊的**。NULL 孤児レコードがあると中断するので、事前に退避 / 削除の判断が必要。退会ユーザーの監査・課金レコードを失う可能性がある。
- down の冪等性: `DROP ... IF EXISTS` / `CREATE OR REPLACE` / cron `IF EXISTS` ガードにより、再実行しても安全（重複適用でエラーにならない）。
- pg_cron 拡張（00031）は他ジョブが使う可能性があるため down では DROP しない。
- 00026 以前の構造を戻す場合はデータ消失リスクがあり、PITR / バックアップ（T-28, M3）前提となる。
- **UP 側の改善要望（未対応 / 別途）**: `00028` の UP は複数の `DROP CONSTRAINT` / `ADD CONSTRAINT` を単一トランザクションで囲んでいない。途中失敗で FK なし・NULL 許容の部分適用状態が残り得るため、本番適用前に UP 全体を `BEGIN; ... COMMIT;` で囲むことを推奨する（既適用済みマイグレーションの改変はハッシュ整合に影響するため、デプロイ前の対応に限る）。
