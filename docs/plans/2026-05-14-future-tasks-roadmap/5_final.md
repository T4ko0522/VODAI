# 5_final: 今後のタスクロードマップ (最終版)

**作成日**: 2026-05-14
**前段**: [0_brief.md](0_brief.md) / [0_acceptance.md](0_acceptance.md) / [1_explore.md](1_explore.md) / [2_plan.md](2_plan.md) / [reviews/2_plan.codex.md](reviews/2_plan.codex.md)
**確定経緯**: Opus 計画 (35 タスク) → Codex 独立レビュー (Approve with concerns / MUST 5 / NICE 4) → User Gate (4 件確定) → 最終版

---

## 確定方針 (User Gate 結果)

| 論点 | 確定内容 |
|---|---|
| Codex MUST 5 件の扱い | 全て反映 (ただし Remotion は別途判断、下記) |
| M1 P0 件数 | Codex 推奨に従い **3-4 件に絞る** (T-05 H-R3 は P1 high へ降格) |
| Remotion 安全境界の着手時期 | **M3 据え置き** (ユーザー判断、意図的な後回し) |
| SSE 再接続方針 | **計画段階では決めず実装フェーズで判断**。Pub/Sub 単体では欠落補完不可な点と要設計判断であることのみ明記 |

---

## エグゼクティブサマリ

### 全体方針

4/26〜5/12 の品質基盤整備で外部レビュー指摘を一巡させた今、次の主軸は以下 3 つ:

1. **Phase 8 SSE 切替の完成** — AI 対話で編集できる状態 (MVP γ) に到達させる
2. **backend 責務分離 (H-R3 / H-R4)** — `worker/main.go` 1188 行の肥大を解消
3. **CI でバックエンド/ワーカーテストを保証** — 回帰検知の自動化

ただし Codex レビューを踏まえ、Opus 案の M1 (2 週間で 7 件 P0) は過密と判断し、**M1 を M1a/M1b/M1c の 3 サイクル (各 1 週弱) に分割**する。Phase 9 好み記憶 (3 レイヤー L 規模) は M2 で「着手まで」、Phase 10/11 と Remotion 安全境界の本格化は M3 で扱う。

### マイルストーン

- **M1a (1 週目)**: SSE event contract 確定 + H-R4 エラーコード集約 + CI 強化 (Codex 推奨順序)
- **M1b (2 週目)**: chat executor 抽出 + worker chunk publish + frontend SSE 切替 + 最小 E2E
- **M1c (3 週目)**: H-R3 残りの抽出 (dispatcher / codegen / reaper) と仕上げ
- **M2 (約 1 ヶ月)**: Phase 9 好み記憶着手 + 観測性 (相関 ID / Prometheus / usage_events) + セキュリティ (Redis レート制限 / Go 入力検証)
- **M3 (将来検討)**: Phase 10/11 詳細設計 + Remotion 安全境界 + 運用基盤 + 公開ページ

### 次の 2 週間で着手すべきタスク (P0 4 件)

Codex 推奨に従い P0 を絞り込み:

1. **T-06** CI - backend `go test` ステップ追加
2. **T-07** CI - worker `pytest` ステップ追加
3. **T-04** Backend - エラーコード定数集約 (H-R4)
4. **T-01a** Backend - SSE event contract / Redis channel / payload schema 固定 (Codex 指摘で新設)

P1 high (M1 内で着手するが P0 ではない):
- **T-05a** Backend - chat executor だけ先行抽出 (H-R3 部分実施)
- **T-01b** Worker - LLM チャンク逐次 Pub/Sub publish (抽出先で実装)
- **T-02** Backend - SSE Pub/Sub bridge 動作確認
- **T-03** Frontend - ポーリング → SSE 切替
- **T-05b** Backend - H-R3 残り抽出 (M1c)

---

## Codex MUST 5 件への反映内容

### MUST-1: M1 過密 → 3 サイクル分割

採用。M1a / M1b / M1c に分割し、各サイクル末で完了条件を区切る。

### MUST-2: T-01 → T-05 順序の手戻りリスク

採用。Codex 推奨順序に再設計:

旧:
```
T-04 H-R4 → T-01 (main.go に chunk publish) → T-05 (usecase 抽出)
```
↓ (chunk publish を移動する手戻り発生)

新:
```
T-04 H-R4
→ T-01a SSE event contract 固定
→ T-05a chat executor 先行抽出 (internal/usecase/chat/)
→ T-01b 抽出先で chunk publish 実装
→ T-02 / T-03 / T-08
→ T-05b H-R3 残り抽出 (dispatcher / codegen / reaper)
```

### MUST-3: Remotion 安全境界の前倒し

**ユーザー判断により MUST 不採用**。M3 (T-29 と統合の T-29b 新設) に据え置く。
ユーザー意思を尊重した意図的な選択であり、本ロードマップでは「MVP γ 段階では sandbox / 実行隔離なし」を許容する前提で進める。
本ロードマップ完了後 (M3 終盤〜次ロードマップ) で必須化する想定。

### MUST-4: SSE 再接続方針

**実装フェーズで判断**。計画段階では以下の制約のみ明記:

- Redis Pub/Sub 単体では切断時の chunk 欠落を補完不可
- 「欠落許容 (best effort)」と「欠落なし (Redis Streams or snapshot API)」のいずれを選ぶかは T-01a (SSE event contract 確定) のタイミングで再決定
- 5_final.md には「**要設計判断**」と明示し、後続実装で必ず決着させる

### MUST-5: T-10 (Phase 9 prompt injection) の責務境界

採用。T-10 概要に「Go は preference 取得と job payload への付与まで / Python は prompt assembly」と明確化する追記を `2_plan.md` の T-10 完了条件に反映する旨を本最終版で記録。

---

## Codex NICE 4 件への反映内容

| NICE | 採否 | 理由 |
|---|---|---|
| SSE 切替に feature flag / fallback | **採用** | 環境変数 (例: `NEXT_PUBLIC_SSE_ENABLED`) で切替可能にする要件を T-03 に追加 |
| usage_events と audit_logs を別タスク分離 | **採用** | T-16 を T-16a (usage_events) / T-16b (audit_logs) に分割 |
| secrets/env 管理棚卸し / DB migration rollback | **採用** | M2 内に T-36 (secrets 棚卸し) / T-37 (migration rollback) を新設 |
| 大粒度タスクのコミット単位サブタスク分割 | **採用** | T-01 / T-03 / T-05 / T-15 / T-16 / T-18 を実装着手時に細分化する旨を `feedback_granular-commits.md` 準拠で運用ルールに明記 |

---

## 改訂版マイルストーン定義

### M1a: SSE 契約 + H-R4 + CI 強化 (約 1 週)

- **目的**: 設計上の前提を固定し、CI で回帰保証を整える
- **含まれるタスク**: T-04, T-06, T-07, T-01a
- **完了条件**:
  - `internal/domain/job/error_code.go` にエラーコードが集約されている
  - SSE event contract (event type / id / retry / final / error payload) が `docs/design/chat-design.md` に明文化されている
  - `.github/workflows/ci-backend.yml` で `go test ./...` がパスする
  - `.github/workflows/ci-worker.yml` で `pytest -q` がパスする

### M1b: chat executor 抽出 + SSE 完成 (約 1 週)

- **目的**: SSE 切替を完成させ MVP γ に到達
- **含まれるタスク**: T-05a, T-01b, T-02, T-03, T-08
- **完了条件**:
  - `internal/usecase/chat/` に chat executor が抽出されている
  - チャット送信 → SSE chunk 受信 → 完了が動作する
  - リロード時に進行中の SSE ストリームを再接続できる (再接続方針は T-01a で確定済み)
  - Playwright で chat-sse の最小 E2E が green

### M1c: H-R3 残り抽出 (約 1 週)

- **目的**: `cmd/worker/main.go` を wiring + signal handling のみに縮退
- **含まれるタスク**: T-05b
- **完了条件**:
  - `cmd/worker/main.go` が 300 行以下に縮退
  - dispatcher / codegen executor / expired chat reaper が `internal/usecase/` 配下に移動
  - go test がパスする

### M2: Phase 9 着手 + 観測性 + セキュリティ (約 1 ヶ月)

- **目的**: Phase 9 好み記憶を 3 レイヤーで着手し、運用基盤を整備
- **含まれるタスク**: T-09, T-10 (責務境界明確化済), T-11, T-12, T-13 (drafts), T-14, T-15, T-16a, T-16b, T-17, T-18, T-19, T-20, T-33, T-34, T-36, T-37
- **完了条件**:
  - Phase 9: Go の preference repo/usecase / Next.js CRUD / Settings ページが動作
  - 好み抽出パイプライン (worker) のドラフトが 1 経路で動く
  - 構造化ログに `request_id` / `job_id` が必ず含まれる
  - Prometheus メトリクスが `/metrics` で公開
  - usage_events / audit_logs への書き込みが実装され Billing UI の FIXME が解消
  - レート制限が Redis 実装
  - OpenAPI スキーマが補完済み
  - secrets/env の棚卸しドキュメントと DB migration rollback 手順が存在

### M3: Phase 10/11 + Remotion 安全境界 + 運用基盤 (将来検討)

- **目的**: 本番運用前段階の最終整備と Phase 10/11 詳細設計
- **含まれるタスク**: T-21, T-22, T-23, T-24, T-25, T-26, T-27, T-28, T-29, T-29b (Remotion 安全境界), T-30, T-31, T-32, T-35
- **完了条件**:
  - testcontainers 統合テスト基盤が CI で動く
  - MinIO / Supabase バックアップ手順がドキュメント化
  - 公開ページ (Terms / Privacy / Status / Contact) が公開可能
  - Phase 10 / Phase 11 の詳細設計が `docs/design/` 配下に存在
  - Remotion 生成コードの sandbox / preset 制限 / 実行タイムアウト / ファイルアクセス境界が設計+実装されている

---

## 改訂版タスク一覧 (差分のみ)

`2_plan.md` の T-01〜T-35 をベースとし、Codex 指摘を反映した変更点を以下に列挙する。差分のないタスクは `2_plan.md` の定義をそのまま採用する。

### T-01 を分割
- **T-01a**: SSE event contract / Redis channel / payload schema 固定 (規模 S / P0 / M1a)
- **T-01b**: LLM チャンク逐次 Pub/Sub publish (規模 M / P1 high / M1b)
  - 依存: T-01a, T-05a (chat executor が抽出先になる)

### T-03 への追記
- 完了条件に「feature flag (`NEXT_PUBLIC_SSE_ENABLED`) でポーリング fallback が選択可能」を追加

### T-05 を分割
- **T-05a**: chat executor だけ先行抽出 (規模 S〜M / P1 high / M1b)
  - 依存: T-04
- **T-05b**: H-R3 残り抽出 (dispatcher / codegen / reaper) (規模 M / P1 / M1c)
  - 依存: T-05a, T-01b

### T-10 への追記
- 概要に「Go は preference 取得と job payload への付与まで / Python は最終 prompt assembly」と責務境界を明記
- 完了条件に「prompt assembly のテストは worker 側で行う」を追加

### T-16 を分割
- **T-16a**: usage_events 書き込み (LLM / render / ASR) (規模 S / P1 / M2)
- **T-16b**: audit_logs 書き込み (認証 / CRUD / 署名 URL) (規模 S / P1 / M2)

### 新規追加タスク

#### T-29b: Remotion 安全境界の設計+実装 (M3)
- **カテゴリ**: セキュリティ
- **優先度**: P2 (User Gate で M3 据え置き判断)
- **規模**: L
- **担当レイヤー**: cross-cutting
- **依存**: T-29 (Section 8 設計)
- **マイルストーン**: M3
- **概要**: Remotion 生成コードの sandbox / preset 制限 / 実行タイムアウト / ファイルアクセス境界 / 依存パッケージ制限を設計+実装する。Codex MUST 指摘事項だが、ユーザー判断により M3 据え置き。
- **完了条件**:
  - 実行隔離の方式 (Worker subprocess / コンテナ / VM2 等) が決定
  - preset ホワイトリストが定義
  - 実行タイムアウトと OOM 対策が動作
- **やらない場合のリスク**: MVP γ 後の公開時点で任意コード実行リスクが残る

#### T-36: secrets / env 管理の棚卸し (M2)
- **カテゴリ**: セキュリティ / ドキュメント
- **優先度**: P2
- **規模**: S
- **担当レイヤー**: cross-cutting
- **依存**: なし
- **マイルストーン**: M2
- **概要**: LLM / ASR / Supabase / MinIO / Redis 周辺の secrets / env 変数を一覧化し、漏れ検知方針とローテーション手順を整理する。
- **完了条件**:
  - 全 secrets が `docs/operations/secrets.md` に列挙
  - ローテーション手順が決まっている
- **やらない場合のリスク**: 漏洩時の影響範囲特定が遅れる

#### T-37: DB migration rollback 手順 (M2)
- **カテゴリ**: 運用
- **優先度**: P2
- **規模**: S
- **担当レイヤー**: cross-cutting
- **依存**: なし
- **マイルストーン**: M2
- **概要**: Phase 9 / usage_events / audit_logs などの migration が増える前に rollback 手順を整備する。
- **完了条件**:
  - 各 migration に対応する `down` スクリプトまたは復元手順が存在
  - dry-run が 1 回実行できている
- **やらない場合のリスク**: migration 失敗時に手動修復が必要

---

## 依存関係 DAG (改訂版)

```mermaid
graph LR
  subgraph M1a["M1a: 契約 + 集約 + CI (1週)"]
    T04["T-04 H-R4 error codes"]
    T06["T-06 CI go test"]
    T07["T-07 CI pytest"]
    T01a["T-01a SSE contract"]
  end

  subgraph M1b["M1b: chat executor 抽出 + SSE (1週)"]
    T05a["T-05a chat executor extract"]
    T01b["T-01b worker chunk publish"]
    T02["T-02 SSE bridge verify"]
    T03["T-03 frontend SSE (+flag)"]
    T08["T-08 E2E chat-sse"]
  end

  subgraph M1c["M1c: H-R3 残り (1週)"]
    T05b["T-05b H-R3 rest extract"]
  end

  subgraph M2["M2: Phase 9 + 観測性 + セキュリティ (1ヶ月)"]
    T09["T-09 preference repo"]
    T10["T-10 prompt injection (Go側)"]
    T11["T-11 /preferences CRUD"]
    T12["T-12 Settings page"]
    T13["T-13 worker extract draft"]
    T14["T-14 structured log corr-id"]
    T15["T-15 Prometheus"]
    T16a["T-16a usage_events"]
    T16b["T-16b audit_logs"]
    T17["T-17 Billing UI"]
    T18["T-18 rate limit Redis"]
    T19["T-19 OpenAPI"]
    T20["T-20 design sync"]
    T33["T-33 Go input schema"]
    T34["T-34 Go API test"]
    T36["T-36 secrets 棚卸し"]
    T37["T-37 migration rollback"]
  end

  subgraph M3["M3: 運用 + Phase 10/11 + Remotion 安全境界"]
    T21["T-21 testcontainers"]
    T22["T-22 autosave conflict"]
    T23["T-23 ASR auto-select"]
    T24["T-24 emotion/ASR latency"]
    T25["T-25 timeline click jump"]
    T26["T-26 2-step signup E2E"]
    T27["T-27 session mgmt UI"]
    T28["T-28 backup"]
    T29["T-29 Section 8"]
    T29b["T-29b Remotion 安全境界"]
    T30["T-30 public pages"]
    T31["T-31 Phase 10 design"]
    T32["T-32 Phase 11 design"]
    T35["T-35 Docker E2E"]
  end

  T04 --> T05a --> T01b --> T02 --> T03 --> T08
  T01a --> T01b
  T01a --> T02
  T03 --> T19
  T05a --> T05b
  T05b --> T09
  T09 --> T10
  T09 --> T11 --> T12
  T09 --> T13
  T05b --> T14 --> T15
  T14 --> T16a --> T17
  T14 --> T16b
  T05b --> T18
  T11 --> T19
  T03 --> T20
  T09 --> T20
  T13 --> T20
  T06 --> T21
  T15 --> T24
  T16a --> T23
  T22 --> T25
  T18 --> T26 --> T27
  T28 --> T30
  T09 --> T29
  T13 --> T29
  T29 --> T29b
  T29 --> T31 --> T32
  T05b --> T33 --> T34
  T06 --> T34
  T07 --> T35
  T21 --> T35
```

### 並列可能ストリーム

- **M1a**: T-04 / T-06 / T-07 / T-01a は全て独立、4 並列可
- **M1b**: T-05a 完了後に T-01b → T-02 → T-03 → T-08 は直列必須 (チャネル設計が依存連鎖)
- **M1c**: T-05b 単独 (`worker/main.go` を集中して触れる)
- **M2**: 3 ストリーム並列
  - Phase 9: T-09 → (T-10 / T-11 → T-12 / T-13)
  - 観測性: T-14 → (T-15 / T-16a → T-17 / T-16b)
  - セキュリティ + 品質: T-18 / T-33 → T-34 / T-36 / T-37
- **M3**: ほぼ独立、優先度の高いものから着手

---

## 時間軸別優先タスク (確定版)

### 次の 2 週間 (P0 4 件、M1a + M1b 前半)

**M1a (1 週目)**:
- T-04 H-R4 エラーコード集約
- T-06 CI go test
- T-07 CI pytest
- T-01a SSE event contract 確定 + 再接続方針決定

**M1b 前半 (2 週目前半)**:
- T-05a chat executor 先行抽出

### 次の 1 ヶ月 (M1 完了 + M2)

- M1b 後半 + M1c で SSE 完成 と H-R3 残り抽出
- Phase 9 着手: T-09 → (T-10, T-11 → T-12, T-13 ドラフト)
- 観測性: T-14 → (T-15, T-16a → T-17, T-16b)
- セキュリティ + 品質: T-18, T-33 → T-34
- 運用補強: T-36, T-37
- ドキュメント: T-19, T-20

### 将来検討 (M3)

- T-21 testcontainers
- T-22 自動保存競合解決
- T-23 ASR 自動選択
- T-24 感情検出 / ASR レイテンシ
- T-25 タイムライン UX
- T-26, T-27 認証 UX
- T-28 バックアップ
- T-29 Section 8 設計
- T-29b Remotion 安全境界 (Codex MUST だが User 判断で M3 据え置き)
- T-30 公開ページ
- T-31, T-32 Phase 10/11 詳細設計
- T-35 Docker E2E

---

## Out of scope

`2_plan.md` の Out of scope を引き継ぎ、以下を明記:

- ビジネス面 (ユーザー獲得 / マネタイズ / 価格戦略)
- Phase 10/11 の**実装**着手 (詳細設計のみ M3 対象)
- 既にクローズ済みのタスクの再評価
- `.env` ファイルの直接編集 (ユーザー管理領域)
- 既存決定済み事項 (Worker アーキテクチャ / プレビュー描画リアーキ) の再設計
- **Remotion コード生成の sandbox / 安全境界**: 設計+実装は M3 (T-29b) に集約。MVP γ では未対応を許容 (User Gate 判断)

---

## 残る要設計判断 (実装フェーズで決着)

以下は本ロードマップでは「実装フェーズで決定」とした項目。各タスクの着手時に必ず決着させる:

1. **SSE 再接続方式**: best effort (Redis Pub/Sub のみ) か 欠落なし (Redis Streams or snapshot API) か
   → T-01a 着手時に決定し `docs/design/chat-design.md` に記録
2. **Phase 9 着手の起点**: 自動抽出 (T-13 worker) から始めるか、手動 Preference CRUD (T-11 / T-12) から始めるか
   → T-09 完了直前に再判断
3. **T-13 worker 好み抽出のスコープ**: `source: chat` のみか、`source: accept_reject` も M2 に同梱するか
   → T-13 着手時に判断
4. **M3 着手の起点**: T-29 (Section 8 設計) から始めるか、T-21 (testcontainers) から始めるか
   → M2 完了時の状況に応じて判断

---

## 既存メモリとの整合性

本ロードマップは以下のメモリ決定を前提とし、変更を伴わない:

- `[[project_worker-architecture]]` — Redis BRPOP 通信、LLM Go 集約、MinIO 保存
- `[[project_preview-rendering-redesign]]` — inputProps 駆動、workspace 非同期化、逆同期明示化
- `[[project_emotion-detection]]` / `[[project_emotion-ft-eval]]` — v4 (2026-04-23) を採用、CCC 0.7561
- `[[feedback_granular-commits]]` — 1 機能 1 コミット (タスク細分化の根拠)
- `[[feedback_gitmoji]]` — gitmoji 必須 (コミット時運用)
- `[[feedback_run-lint]]` — 実装完了時に pnpm lint 実行 (M1 以降のコミット運用)

---

## 完了条件 (本ロードマップ全体)

本ロードマップは以下が達成された時点で「次のロードマップに移行可」と判断する:

- M1a / M1b / M1c の完了条件が全て満たされる
- M2 の Phase 9 着手 / 観測性整備 / セキュリティ強化が完了
- M3 タスクの優先順位がユーザー判断で再確定されている (次ロードマップで詳細化)

---

## 改訂履歴

- 2026-05-14: 初版作成 (Opus 計画 + Codex レビュー + User Gate を統合)
