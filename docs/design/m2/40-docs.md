# 40. ドキュメント — OpenAPI 補完 / design 同期

**上位**: [00-overview.md](00-overview.md)
**対象タスク**: T-19 / T-20
**スコープ**: M2 終盤のドキュメント同期。各ストリームの実装が一段落した時点で**最終同期**として実施する。

---

## 0. このドキュメントが扱う範囲

| ID | 内容 | 主な触れ先 |
|----|------|-----------|
| T-19 | OpenAPI 補完 (`/preferences` / `/analyze` / `/jobs/{jobId}` / `/stream` / 観測性関連) | `openapi/public/v1/openapi.yaml` + `openapi/public/v1/paths/` + `components/` |
| T-20 | 設計同期 (chat-design / preference-design / implementation-order) | `docs/design/*.md` / `docs/implementation/implementation-order.md` |

両者とも **M2 のどのタスクにも依存**するため、**M2 末尾の同期タスク** として位置づける。

---

## 1. T-19: OpenAPI 補完

### 1.1 現状

- `openapi/public/v1/openapi.yaml` (98 行) は分割形式 (`paths/` / `components/` に `$ref`)
- 既存 30 endpoints: auth (12) / projects (3) / profile (2) / storage (1) / chat (1: `/chat/messages` のみ) / conversations (3) / workspace (2) / storage upload (1) / export (5)
- **未定義**:
  - `/chat/messages/{messageId}/stream` (実装済み、OpenAPI 反映なし)
  - `/analyze` 群 (`/analyze/{jobId}` / `/analyze/{jobId}/result/{kind}`)
  - `/jobs/{jobId}` (job 状態取得 — 実装済みなら反映)
  - `/jobs/{jobId}/codegen` (実装済み、未反映)
  - `/preferences` / `/preferences/{preferenceId}` (T-11 で新規実装、同時反映)
  - `/usage/summary` / `/usage/timeline` (T-17 で新規実装、同時反映)

### 1.2 追加するパスの一覧

#### 1.2.1 Chat SSE
```yaml
/api/v1/chat/messages/{messageId}/stream:
  $ref: paths/api_v1_chat_messages_messageId_stream.yaml
```
- レスポンスは `text/event-stream` (Content-Type)
- イベント: `chunk` / `final` / `error` (M1 で確定する SSE event contract と整合)

#### 1.2.2 Analyze
```yaml
/api/v1/analyze:
  $ref: paths/api_v1_analyze.yaml
/api/v1/analyze/{jobId}:
  $ref: paths/api_v1_analyze_jobId.yaml
/api/v1/analyze/{jobId}/result/{kind}:
  $ref: paths/api_v1_analyze_jobId_result_kind.yaml
```
- `kind` enum: `transcript` / `emotion` / `scenes` / `silence` / `events`

#### 1.2.3 Jobs
```yaml
/api/v1/jobs/{jobId}:
  $ref: paths/api_v1_jobs_jobId.yaml
/api/v1/jobs/{jobId}/codegen:
  $ref: paths/api_v1_jobs_jobId_codegen.yaml
```

#### 1.2.4 Preferences (T-11 と同期)
```yaml
/api/v1/preferences:
  $ref: paths/api_v1_preferences.yaml
/api/v1/preferences/{preferenceId}:
  $ref: paths/api_v1_preferences_preferenceId.yaml
```
- Zod スキーマ (`frontend/src/app/api/v1/preferences/schema.ts`) と一致させる
- 詳細は [10-phase9-preference.md §5.3](10-phase9-preference.md#53-zod-スキーマ-抜粋)

#### 1.2.5 Usage (T-17 と同期)
```yaml
/api/v1/usage/summary:
  $ref: paths/api_v1_usage_summary.yaml
/api/v1/usage/timeline:
  $ref: paths/api_v1_usage_timeline.yaml
```

#### 1.2.6 タグ追加
```yaml
tags:
  - name: Analyze
    description: 解析ジョブ (ASR / 感情検出 / シーン検出)
  - name: Jobs
    description: 汎用ジョブ状態取得
  - name: Preferences
    description: 編集嗜好 CRUD
  - name: Usage
    description: 利用量集計
```

### 1.3 共通スキーマ追加 (`components/schemas/`)

| Schema | 用途 |
|--------|------|
| `Preference` | Phase 9 嗜好レコード ([10-phase9-preference.md §5.3](10-phase9-preference.md#53-zod-スキーマ-抜粋)) |
| `PreferenceSource` | enum |
| `UsageSummary` | type 別 amount 合計 |
| `UsageTimelineEntry` | 日次 amount |
| `JobStatus` | ジョブ状態 enum |
| `ErrorResponse` | エラーフォーマット (00-overview §3.1 整合: `error_code` / `message` / `details`) |

### 1.4 型生成の検証手順

```bash
pnpm --dir frontend generate:openapi   # 仕様書の正規化
pnpm --dir frontend generate:types     # TS 型を再生成
pnpm --dir frontend lint              # 既存呼び出し側で型エラーが出ないか
pnpm --dir frontend test              # vitest で route テストが green
```

### 1.5 完了条件 (T-19)

- [ ] 上記 4 群 (stream / analyze / jobs / preferences / usage) の path 定義が追加
- [ ] `Preference` 等の共通 schema が追加
- [ ] `pnpm --dir frontend generate:types` が成功
- [ ] 自動生成された TS 型が既存実装と矛盾しない (lint パス)
- [ ] OpenAPI spec の lint (`spectral lint` 等が CI にあれば) パス
- [ ] エラーレスポンスフォーマットが `ErrorResponse` schema に統一

### 1.6 タイミング

- M2 ストリーム B (観測性) のうち T-17 が完成した直後
- ストリーム A (Phase 9) の T-11 完成後
- M2 最終週に**まとめて反映**することで PR ノイズを減らす

---

## 2. T-20: 設計同期

### 2.1 ゴール

M2 実装で変更が発生した設計書の **「最終同期」日付を更新** し、進行中 / 残タスクのチェックボックスを現状と一致させる。

### 2.2 同期対象ドキュメント

#### 2.2.1 `docs/design/chat-design.md`
- SSE 切替完了の反映 (M1 で確定済み)
- M2 で T-10 prompt injection が入った後、システムプロンプト構築箇所の記述を更新
- ステップ 11 (フロント受信切替) のチェックボックスを完了に

#### 2.2.2 `docs/design/preference-design.md`
本書 [10-phase9-preference.md §10](10-phase9-preference.md#10-上位設計-preference-designmd-への反映が必要な改訂) に列挙した改訂を反映:
- §4.1 担当分担表: 推奨案 (Python 候補抽出 / Go LLM 抽出) に更新
- §12 未決定事項: バッチ実行方式の確定内容を反映
- §11 依存関係図: 候補抽出ノード追加
- **Codex MUST-5 の扱い**を補記 (採用/不採用とその理由)

#### 2.2.3 `docs/implementation/implementation-order.md`
- 「最終同期」を M2 完了日に更新
- Phase 5 残課題のチェックを解消:
  - [x] type ごとの input スキーマ検証 ← T-33
  - [x] 認証失敗を WARN ログ + メトリクス反映 ← T-14 + T-15
  - [x] Prometheus exporter ← T-15
  - [x] JSON 構造化ログ ← T-14
  - [x] API テスト ← T-34
  - [x] H-R3 / H-R4 ← M1
- Phase 9 着手状況を反映 (T-09 / T-10 / T-11 / T-12 完了、T-13 ドラフト)
- Phase 8 SSE 切替を完了に
- M3 残タスクを次フェーズに列挙

#### 2.2.4 `docs/design/product-design.md`
- Section 8 (LLM / メモリ設計) は M2 で**着手しない** (M3 T-29 のスコープ)
- ただし「Section 8 起草準備として M2 で確定した責務境界」を簡潔に注記する (1 段落)

### 2.3 反映ルール (5_final.md 起源も統合)

5_final.md M2 関連の判断結果も以下の通り反映:

| 項目 | 反映先 |
|------|--------|
| MUST-5 (T-10 責務境界) の不採用判断 | preference-design.md + 5_final.md 補記 |
| usage_type に asr_seconds を含めない判断 (推奨案 A 採用時) | implementation-order.md + 5_final.md 補記 |
| `/metrics` 公開境界 (SERVICE_TOKEN) | 別途運用 docs 化は M3、M2 では README 1 段落 |
| レート制限の Next.js / Go 共有 Redis 方式 | implementation-order.md + chat-design.md |

### 2.4 完了条件 (T-20)

- [ ] 4 ドキュメントの「最終同期」が M2 完了日に揃う
- [ ] 進行中 / 残タスクのチェックボックスが現状と一致
- [ ] preference-design.md の責務境界が更新済み
- [ ] implementation-order.md の Phase 5 残タスクが消化
- [ ] 5_final.md 補記 (要設計判断の最終決着 4 項目) が反映

### 2.5 タイミング

- M2 ストリーム A / B / C の全て一段落した時点 (M2 最終週)
- T-19 と**ほぼ同時** (両者ともドキュメント整合タスク)

---

## 3. 着手順序

```
T-11 (Preferences CRUD)
T-15 (Prometheus)
T-16 (usage_events / audit_logs)
T-17 (Billing UI)
T-33 (input schema)
T-18 (rate limit)
  ↓ 全部完了後
T-19 (OpenAPI 補完)
T-20 (design 同期)
```

T-19 と T-20 は **M2 最終週**にまとめて実施。

### 3.1 ドキュメント生成の落とし穴

- `pnpm --dir frontend generate:types` が **エラーで止まる場合の対処**:
  - 既存 route が新 OpenAPI に従っていない場合は実装側を修正 (OpenAPI が真のソース、00-overview §3.5)
  - 既存テストが古い型を期待している場合はテスト fixture を更新
- **typo / 不一致が PR で大量発生**しないよう、T-19 着手前に `git diff openapi/` をレビュー

---

## 4. M2 内 ドキュメント 完了条件 (チェックリスト)

00-overview.md §5.4 と同じ:

- [ ] OpenAPI に `/stream` / `/analyze*` / `/jobs/{jobId}` / `/preferences*` が定義され、`pnpm --dir frontend generate:types` が成功
- [ ] chat-design.md / preference-design.md / implementation-order.md の「最終同期」日付が M2 完了日に更新
- [ ] 5_final.md に MUST-5 / asr_seconds の最終判断が補記

---

## 5. リスク

| リスク | 対策 |
|--------|------|
| OpenAPI と実装の差分が広がりすぎてマージできない | M2 終盤に「OpenAPI 検証スクリプト」を 1 度通す。差分が大きければ T-19 のスコープを 4 群のうち優先 2 群に絞る |
| `generate:types` が CI で動かない | M1 終了時点で 1 度走らせ、`pnpm` バージョン依存の不具合を先に潰す |
| design 同期の更新が個別レビューで遅延 | T-20 は **1 PR でまとめて** 実施。差分レビューを 1 回で済ます |
| 5_final.md 改訂を忘れる | T-20 完了条件に「5_final.md 補記」を含める |

---

## 6. 改訂履歴

- 2026-05-14: 初版作成
