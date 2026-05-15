# M2 設計書: 全体方針

**ロードマップ前段**: [5_final.md](../../plans/2026-05-14-future-tasks-roadmap/5_final.md) の M2 セクション
**作成日**: 2026-05-14
**位置づけ**: M2 (約 1 ヶ月) で扱う 16 タスクの横断方針を固定し、各テーマ別設計書 (10〜50) への分担を定める「目次 + 技術合意ドキュメント」。

---

## 1. 目的

M1 (SSE 切替 / H-R3 / H-R4 / CI 強化) で **MVP γ** に到達した直後、本ロードマップの中核である M2 を**「実装着手可能なレベル」まで設計を固める**ことが本ドキュメント群の目的。

M2 が完了した時点で達成される状態:

- Phase 9 好み記憶が 3 レイヤーで動作 (DB / CRUD / Settings UI / 抽出ドラフト)
- 構造化ログ・Prometheus・usage_events・audit_logs の運用基盤がそろう
- Redis ベースのレート制限と Go 側入力検証でセキュリティ穴を埋める
- OpenAPI / 設計同期 / secrets 棚卸し / migration rollback で運用前提を整える

---

## 2. スコープ

### 2.1 含めるタスク (M2 対象 16 件)

5_final.md のマイルストーン定義より:

| ID | タイトル | 担当レイヤー | 規模 | テーマ |
|----|----------|--------------|------|--------|
| T-09 | preference repository / usecase 骨格 | backend | M | Phase 9 |
| T-10 | LLM プロンプト注入 (Go 側、責務境界明記) | backend | S | Phase 9 |
| T-11 | `/preferences` CRUD ルート | frontend | S | Phase 9 |
| T-12 | Settings → Preferences ページ | frontend | M | Phase 9 |
| T-13 | 好み抽出パイプライン (ドラフト) | worker | L | Phase 9 |
| T-14 | 構造化ログ相関 ID 統合 | backend | M | 観測性 |
| T-15 | Prometheus メトリクス実装 | backend | M | 観測性 |
| T-16a | usage_events 書き込み | backend | S | 観測性 |
| T-16b | audit_logs 書き込み | backend | S | 観測性 |
| T-17 | Billing UI 本実装 (FIXME 解消) | frontend | S | 観測性 |
| T-18 | レート制限 Redis 化 | backend | M | セキュリティ |
| T-33 | Go 側 type 別 input スキーマ検証 | backend | S | セキュリティ |
| T-34 | Go API テスト (入力検証 / 正常系) | backend | M | セキュリティ |
| T-19 | OpenAPI スキーマ補完 | cross-cutting | S | ドキュメント |
| T-20 | design 同期 (chat / preference / order) | cross-cutting | S | ドキュメント |
| T-36 | secrets / env 管理棚卸し | cross-cutting | S | 運用 |
| T-37 | DB migration rollback 手順 | cross-cutting | S | 運用 |

### 2.2 含めないタスク (M2 で扱わない)

- **Phase 10 / Phase 11 の詳細設計と実装** — M3 (T-31 / T-32) で扱う。本設計書では Phase 9 が依存される拡張点だけ簡潔に触れる
- **Remotion 安全境界 (T-29b)** — User Gate 判断により M3 据え置き
- **`accept_reject` 経路の好み抽出** — `source: chat` のみを T-13 のドラフトスコープとする (5_final.md「残る要設計判断 3」)
- **Phase 9 完成 (UI / 自動学習の本実装)** — M2 は「**着手**」までを目標とし、worker 抽出 (T-13) 完了は M3 にまたぐことを許容
- **testcontainers 統合テスト基盤 (T-21)** — M3
- **公開ページ (T-30) / バックアップ (T-28)** — M3

---

## 3. 横断的な技術方針 (M2 共通合意)

各テーマ別設計書が個別判断する前に、**ここで先に決めておく**横断ルール。これにより 5 つの子設計書間で矛盾が発生しないようにする。

### 3.1 エラーコード

- **既存規約を踏襲**: `ERR_TRANSIENT_*` / `ERR_PERMANENT_*` / `ERR_RESOURCE_*` の 3 系統 (`internal/domain/job/error_code.go`)
- **T-33 の入力検証失敗は `ERR_PERMANENT_INVALID_INPUT_*`** に分類
- **T-18 のレート制限超過は `ERR_RESOURCE_RATE_LIMIT_EXCEEDED`** とし HTTP 429 を返す
- **T-09 〜 T-13 (preference)** で新規エラーが必要な場合は `ERR_PERMANENT_PREFERENCE_*` プレフィクスを新設
- 詳細プレフィクス一覧は `30-security.md` でまとめる

### 3.2 ログ / 相関 ID

- **すべての INFO 以上ログに `request_id` (HTTP 起点) または `job_id` (worker 起点) のいずれかを付与** — T-14 で実装
- フィールド命名: `request_id` / `job_id` / `user_id` / `duration_ms` / `service` / `error_code` を標準キーとする
- **context.Context 経由でロガーを受け取る** (.claude/rules/backend.md「context.Context を struct に保持しない」と整合)
- worker (Python) 側は将来検討 — M2 では Go backend のみ
- 詳細は `20-observability.md` に集約

### 3.3 Prometheus メトリクス

- **命名規約: `vodai_<subsystem>_<name>_<unit>`** (例: `vodai_http_request_duration_seconds`, `vodai_queue_depth`)
- ラベルは **基数爆発を避ける** ため、`user_id` / `job_id` 等の高基数フィールドは原則ラベルにしない (例外: T-24 ジョブ単位レイテンシ → M3)
- `/metrics` は **SERVICE_TOKEN 認証 or 内部ネットワーク限定** で公開 (公開原則は T-15 で詳細化)
- 最低 5 メトリクス: HTTP / ジョブキュー深さ / LLM レイテンシ / レンダー時間 / 認証失敗カウンタ
- 詳細は `20-observability.md`

### 3.4 DB / migration

- **migration ツール**: 既存運用 (今回新規導入なし) を維持
- **rollback ポリシー (T-37)**: すべての新規 migration に対し **down スクリプト or 復元手順** を同梱する。データ移行を伴うものは「dry-run を 1 回実行」を完了条件とする
- **新規スキーマは M2 内で発生しない想定** (preference_profiles は作成済み、usage_events / audit_logs も作成済み)。発生した場合は `40-docs.md` で改訂を扱う
- 詳細は `50-ops.md`

### 3.5 API contract / OpenAPI

- **OpenAPI が真のソース** — `openapi/public/v1/openapi.yaml` を更新後 `pnpm --dir frontend generate:types` で TS 型を再生成
- **`/preferences` (T-11)** のスキーマ定義を T-19 で同時補完
- **`/stream` / `/analyze*` / `/jobs/{jobId}`** は M1 完了時点で実装済み、OpenAPI 反映だけ M2 で実施
- 詳細は `40-docs.md`

### 3.6 レイヤー責務 (既存ルール再確認)

- **Next.js API Routes** (T-11) は **CRUD のみ**。`weight` 更新や RLS 越境のチェックなど、状態遷移ロジックは Go に置く (`.claude/rules/nextjs_backend.md`)
- **Go backend** (T-09 / T-10 / T-14〜T-18 / T-33 / T-34) が **状態遷移 / 業務ロジック / プロンプト組み立て** を握る (`.claude/rules/backend.md`)
- **Python worker** (T-13) は **抽出パイプラインのみ**。Go 契約に従って結果を返す。Remotion コード生成には関与しない (`[[project_worker-architecture]]`)
- **Frontend** (T-12 / T-17) は **Server Component デフォルト** で、`useState`/`useEffect` 必要部分のみ `"use client"` (`.claude/rules/frontend.md`)

### 3.7 テスト方針

- **Go**: T-09 / T-33 で **境界値含むユニットテスト**、T-34 でハンドラ層の正常系 + 入力検証テスト
- **Python**: T-13 で抽出ロジックの **pytest**。重い ML モデル DL を伴うものはマーカー除外 (T-07 と整合)
- **Frontend**: T-11 で **Vitest による route テスト**、T-12 は **Playwright で閲覧 / 削除フロー**
- **E2E** はチャット SSE が M1 で確立済み。M2 では Preferences 系のみ追加
- **flaky テスト禁止** (`.claude/rules/backend.md`): `time.Sleep` 依存禁止、明示的な待ち合わせを使う

### 3.8 コミット運用

- **gitmoji 必須** (`[[feedback_gitmoji]]`)
- **1 機能 1 コミット** (`[[feedback_granular-commits]]`) — 大粒度タスクは実装着手時に細分化
- **実装完了時に lint 実行** (`[[feedback_run-lint]]`)
- T-33 / T-34 のテスト追加など細分化可能なタスクは **コミット単位で完結する粒度に分割**

---

## 4. 実装ストリームと進行順

M2 は **3 ストリーム並列** で進める。各ストリームの内部順序は厳守。

### 4.1 ストリーム A: Phase 9 好み記憶

```
T-09 (Go preference repo/usecase)
   ├─ T-10 (LLM prompt injection — Go 側まで)
   ├─ T-11 (/preferences CRUD)
   │     └─ T-12 (Settings page)
   └─ T-13 (Worker 抽出ドラフト)
```

- **入口**: T-09 (M1 の T-05b: H-R3 残り抽出 完了後に着手可能)
- **完了条件**: 好み一覧の閲覧 / 削除が UI から動く + Worker 抽出が 1 経路で動く
- **責務境界 (Codex MUST-5)**: M2 計画段階では判断保留。T-10 着手時に案 A (Go 集約) / 案 B (MUST-5 採用継続) のいずれかを確定。詳細は [10-phase9-preference.md §2](10-phase9-preference.md#2-責務境界-実装着手時に再判断-m2-user-gate-結果)

### 4.2 ストリーム B: 観測性

```
T-14 (相関 ID 統合)
   ├─ T-15 (Prometheus)
   ├─ T-16a (usage_events)
   │     └─ T-17 (Billing UI)
   └─ T-16b (audit_logs)
```

- **入口**: T-14 (M1 の T-05b 完了後)
- **完了条件**: 全 INFO 以上ログに相関 ID が付き、`/metrics` で 5 種類以上のメトリクスが取れる + Billing UI の FIXME 解消

### 4.3 ストリーム C: セキュリティ + 品質 + 運用

```
T-18 (rate limit Redis 化)
T-33 (Go input schema 検証) ─→ T-34 (Go API test)
T-36 (secrets 棚卸し)        — 独立
T-37 (migration rollback)    — 独立
```

- **入口**: T-18 / T-33 / T-36 / T-37 は M1 の T-05b 完了後または独立して着手可能
- **完了条件**: マルチインスタンスでもレート制限が機能、ハンドラ層が境界値テストでカバー、secrets / migration rollback が文書化

### 4.4 ドキュメント (横断)

```
T-19 (OpenAPI 補完)     — T-11 完了後に /preferences を追加
T-20 (design 同期)      — T-09 / T-13 着手後に随時更新
```

T-19 と T-20 は M2 終盤 (各ストリームが一段落した時点) で**最終同期**を行う。

### 4.5 並列可能性

- A / B / C の 3 ストリームは触るファイルがほぼ重ならないため**並列可**
  - A: `internal/usecase/preference/`, `app/api/v1/preferences/`, `worker/src/preference/`
  - B: `internal/observability/`, `internal/middleware/log/`, `internal/usecase/metering/`
  - C: `internal/middleware/ratelimit/`, `internal/app/api/*/*.go` (input validation)
- ストリーム内は依存順守 (上記 DAG のとおり)
- T-17 (Billing UI) と T-12 (Settings page) は **フロントエンドの src/app 配下が衝突** する可能性があるため、共通 layout への変更が発生したらレビューで揃える

---

## 5. M2 完了条件 (全体)

5_final.md M2 完了条件を踏襲し、判定可能な形に具体化:

### 5.1 Phase 9 (ストリーム A)

- [ ] `internal/usecase/preference/` に Get / Create / Update / Delete / UpdateWeight の usecase が存在し、各 1 件以上の単体テストが green
- [ ] RLS 越境テスト (他ユーザの preference が見えない) が 1 件以上 green
- [ ] `/api/v1/preferences` の GET / POST / PATCH / DELETE が動作し、Vitest route テストが green
- [ ] `/settings/preferences` で好み一覧 / 削除 / weight 表示が動作 (Playwright 1 シナリオ green)
- [ ] LLM 呼び出し直前の preference fetch がスタブ化可能、好み 0 件でも壊れない
- [ ] Worker の好み抽出 (source: chat) が pytest で 1 件以上 green
- [ ] preference-design.md の責務境界 (Go / Python) が T-20 で反映済み

### 5.2 観測性 (ストリーム B)

- [ ] すべての INFO 以上 Go ログに `request_id` または `job_id` が含まれる (e2e で抽出確認)
- [ ] `/metrics` で 5 種類以上のメトリクスが公開され、命名が `vodai_<subsystem>_<name>` 規約に揃っている
- [ ] `usage_events` に LLM / render / ASR の 3 種類が記録される (M2 では Go ハンドラ経路。worker 経路は M3)
- [ ] `audit_logs` に 認証成功失敗 / プロジェクト CRUD / 署名 URL 発行 が記録される
- [ ] BillingContent.tsx の FIXME が消え、過去 N 日分の集計が表示される
- [ ] 認証失敗 WARN ログとメトリクスカウンタが連動 (implementation-order.md Phase 5 残課題解消)

### 5.3 セキュリティ + 品質 (ストリーム C)

- [ ] レート制限が Redis 実装に置換され、再起動でリミットが消えない (統合テスト green)
- [ ] type ごとの input スキーマ検証が render / plan / codegen / analyze / chat_understanding の全てに存在
- [ ] 主要エンドポイント (render / plan / codegen / chat / conversations / preferences) に正常系 + 境界値テストが各 1 件以上
- [ ] T-34 が CI (T-06 = `go test ./...`) で実行される

### 5.4 ドキュメント + 運用

- [ ] OpenAPI に `/stream` / `/analyze*` / `/jobs/{jobId}` / `/preferences*` が定義され、`pnpm --dir frontend generate:types` が成功
- [ ] chat-design.md / preference-design.md / implementation-order.md の「最終同期」日付が M2 完了日に更新
- [ ] `docs/operations/secrets.md` が存在し、全 secrets と rotation 手順が記載
- [ ] 各 migration に対応する down スクリプトまたは復元手順が存在し、dry-run が 1 回実行済み

---

## 6. 子設計書への分担

| ファイル | 扱うテーマ | 主担当タスク |
|---------|-----------|--------------|
| [10-phase9-preference.md](10-phase9-preference.md) | Phase 9 好み記憶の 3 レイヤー設計 | T-09 / T-10 / T-11 / T-12 / T-13 |
| [20-observability.md](20-observability.md) | 構造化ログ / Prometheus / usage_events / audit_logs / Billing UI | T-14 / T-15 / T-16a / T-16b / T-17 |
| [30-security.md](30-security.md) | Redis レート制限 / Go 入力検証 / API テスト | T-18 / T-33 / T-34 |
| [40-docs.md](40-docs.md) | OpenAPI 補完 / 設計同期 | T-19 / T-20 |
| [50-ops.md](50-ops.md) | secrets 棚卸し / migration rollback | T-36 / T-37 |

各子設計書は本ドキュメントの **§3 横断的な技術方針** に従う。矛盾が見つかった場合は子設計書側を本ドキュメントに合わせる (本ドキュメントが上位)。

---

## 7. 残る要設計判断 (実装フェーズで決着)

5_final.md「残る要設計判断」のうち M2 関連:

1. **Phase 9 着手の起点** — 自動抽出 (T-13 worker) から始めるか、手動 Preference CRUD (T-11 / T-12) から始めるか
   → **手動 CRUD 先行** を採用 (M2 計画段階 User Gate)。詳細 [10-phase9-preference.md §8.1](10-phase9-preference.md#81-phase-9-着手の起点-5_finalmd-残る要設計判断-2)
1b. **Phase 9 LLM 責務境界 (Codex MUST-5)** — Python が prompt assembly を担うか、Go 集約か
   → **M2 計画段階では判断保留**。T-10 着手時に案 A / 案 B のいずれかを確定。詳細 [10-phase9-preference.md §2](10-phase9-preference.md#2-責務境界-実装着手時に再判断-m2-user-gate-結果)
2. **T-13 worker 好み抽出のスコープ** — `source: chat` のみか、`source: accept_reject` も同梱するか
   → **T-13 着手時に判断**。`10-phase9-preference.md` で MVP スコープを定義し、accept_reject は別タスク扱い (M3 候補) と明示
3. **バッチ抽出の実行方式** — Go goroutine タイマー / 外部 cron / Kubernetes CronJob (preference-design.md §12 未決)
   → **T-13 設計時に判断**。`10-phase9-preference.md` でデフォルト案 (Go goroutine タイマー) を提案し、運用観点の比較を残す
4. **Prometheus 公開境界** — SERVICE_TOKEN / 内部ネットワーク / リバプロ経由のいずれを取るか
   → **T-15 着手時に判断**。`20-observability.md` で 3 案併記
5. **レート制限 key 設計** — IP / user_id / endpoint の組み合わせ
   → **T-18 着手時に判断**。`30-security.md` で 3 軸の比較表を残す
6. **secrets ローテーション頻度** — 90 日 / 180 日 / 漏洩時のみ
   → **T-36 着手時に判断**。`50-ops.md` でデフォルト案 (180 日 + 漏洩時即時) を提案

---

## 8. リスクと依存

### 8.1 リスク

| リスク | 影響 | 緩和策 |
|--------|------|--------|
| M1 が遅延し M2 着手が後ろ倒し | 全 16 タスクのスケジュール圧迫 | M2 内で **P1 (T-09 / T-14 / T-18 / T-33)** を優先し、P2 (T-17 / T-36 / T-37) は M3 にスライド可とする |
| T-09 → 子タスクへの依存連鎖が長い | ストリーム A が遅延すれば B/C は影響しない | A / B / C を**並列実行**する前提を死守 |
| T-13 (worker) が L 規模 | M2 内完了が難しい | **M2 ではドラフト 1 経路まで** とし、accept_reject は M3 |
| Prometheus 公開によるセキュリティ穴 | 内部メトリクス漏洩 | `/metrics` は **必ず認証 or 内部限定** で公開、未決の場合は実装を保留 |
| OpenAPI 反映漏れ | 型生成と実装の乖離 | T-19 を M2 終盤 (T-11 / T-15 完了後) に**必須実施** |

### 8.2 依存 (M1 完了が前提)

- **T-05b (H-R3 残り抽出)** が完了していないと T-09 / T-14 / T-18 の置き場所が確定しない
- **T-04 (H-R4 エラーコード集約)** が完了していないと T-33 の検証エラーコードが分散する
- **T-06 (CI go test)** が完了していないと T-34 の追加テストが回らない
- **T-07 (CI pytest)** が完了していないと T-13 のテストが CI で実行されない

これらが満たされない場合は M2 着手を見送る。

---

## 9. メモリとの整合性

本ドキュメント群は以下のメモリを前提とし、変更を伴わない:

- `[[project_worker-architecture]]` — Redis BRPOP 通信、LLM Go 集約、MinIO 保存 (T-09 / T-13 の責務境界の根拠)
- `[[project_preview-rendering-redesign]]` — inputProps 駆動 (M2 では直接影響なし、整合だけ確認)
- `[[feedback_granular-commits]]` — 1 機能 1 コミット (大粒度タスクの細分化根拠)
- `[[feedback_gitmoji]]` — gitmoji 必須
- `[[feedback_run-lint]]` — 実装完了時に lint
- `[[feedback_server-side-auth]]` — Settings UI (T-12) は Server Component デフォルト
- `[[reference_env-permission]]` — secrets 棚卸し (T-36) で `.env*` への Read/Edit は不可、ユーザー編集依頼で対応

---

## 10. 改訂履歴

- 2026-05-14: 初版作成 (5_final.md M2 セクション + Codex MUST 反映を統合)
