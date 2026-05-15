# 1_explore: 探索結果

## サマリ

**最重要ギャップ 3 件:**

1. **Phase 9 好み記憶 (L 規模)** — 完全設計済みだが backend / worker / frontend すべて実装ゼロ。`preference_profiles` テーブル以外何もない。
2. **Phase 8 SSE 切替 (S〜M)** — SSE プロキシは完成しているがフロントエンドがポーリングのまま。worker の chunk 逐次 Pub/Sub 実装が前提ブロッカー。
3. **CI にバックエンド・ワーカーテストがない** — `go test` / `pytest` ともに CI ワークフロー未追加。コード変更のたびに回帰保証がない状態。

その他のギャップ:
- H-R3 / H-R4 (Go backend 責務分離) は `implementation-order.md` に追加済みで未着手
- OpenAPI スキーマ乖離: `/stream` / `/analyze*` / `/jobs/{jobId}` / `/preferences*` が欠落
- `usage_events` / `audit_logs` テーブルは存在するが書き込みコード 0 件
- Prometheus メトリクス未実装、構造化ログに相関 ID / ジョブ ID なし
- レート制限がインメモリのみ (Redis 置換が計画済み)

---

## 関連ファイル (主要参照先)

- `docs/implementation/implementation-order.md` — フェーズ別実装状況 (最終同期 2026-05-08)
- `docs/design/product-design.md` — 製品設計全体 (Section 8 LLM/メモリ設計は TBD)
- `docs/design/chat-design.md` — チャット・AI パイプライン設計 (SSE ステップ 11 未完)
- `docs/design/preference-design.md` — 好み記憶設計 (DB テーブルのみ、実装ゼロ)
- `docs/memo/progress-since-2026-04-26.md` — 4/26〜5/12 進捗 (225 コミット / 624 ファイル変更)
- `backend/cmd/worker/main.go:L29,L89-97,L327,L387,L511,L628,L882` — H-R3/H-R4 対象 (1188 行)
- `backend/internal/domain/job/error_code.go` — プレフィクス定数のみ、具体コードは worker/main.go に散在
- `backend/internal/observability/metrics/.gitkeep` — Prometheus 未実装
- `backend/internal/usecase/` — `codegen/` `chat/` のみ、`preference/` なし
- `frontend/src/features/editor/domains/layout/hooks/use-editor-ui-state.ts:L189-200` — SSE 未切替 (ポーリング継続)
- `frontend/src/features/editor/domains/workspace/services/chat-api.ts:L44-46` — SSE 未実装コメント
- `frontend/src/app/api/v1/chat/messages/[messageId]/stream/route.ts` — SSE プロキシ実装済み
- `frontend/src/app/(authed)/settings/` — `preferences/` ページなし
- `frontend/src/features/billing/BillingContent.tsx:L42` — FIXME 開発用 UI
- `openapi/public/v1/openapi.yaml` — `/stream` / `/analyze*` / `/jobs/{jobId}` / `/preferences*` 欠落
- `.github/workflows/ci-backend.yml` — `go test` ステップなし
- `.github/workflows/ci-worker.yml` — `pytest` ステップなし
- `.github/workflows/ci-frontend.yml` — `pnpm test:coverage` あり (フロントのみ通過)
- `frontend/e2e/` — チャット / SSE / 好み関連 E2E テストなし
- `backend/internal/infra/redis/integration_test.go` — `//go:build integration` タグ使用、testcontainers 未導入

---

## データフロー (現状と未完区間)

```
[ユーザー入力]
  → (frontend) EditorChat → sendChatMessage (REST POST)
  → (Next.js API) /chat/messages
  → (Go backend) chat handler → Redis キュー投入
  → (Python worker) 感情検出 / 意図抽出 → LLM 呼び出し
  → [TODO] chunk 逐次 Pub/Sub publish (worker/main.go:L598-600 コメント)
  → (Go backend) SSE プロキシ (実装済み)
  → (Next.js API) /stream プロキシ (実装済み)
  → [TODO] frontend SSE 受信切替 (issue #18、現在ポーリング)

[好み記憶フロー (設計のみ)]
  → preference_profiles テーブル (DB 作成済み)
  → [TODO] 抽出 / 重み更新 / プロンプト注入 (backend / worker / frontend 全て未実装)
```

---

## 1. ドキュメント駆動の未完タスク

### 1.1 implementation-order.md

**H-R3: `cmd/worker/main.go` ビジネスロジック抽出**
- 場所: `backend/cmd/worker/main.go` (1188 行)
- 内容: `dispatchJobs` (L327) / `consumeResult` (L387) / `executeCodegenJob` (L511) / `executeChatUnderstandingJob` (L628) / `reapExpiredChats` (L882) が main パッケージに直置き
- 目標: `internal/usecase/` 配下へ抽出
- 規模: M (数日)

**H-R4: エラーコード定数の集約**
- 場所: `backend/cmd/worker/main.go:L29,L89-97`
- 内容: `staleLockErrorCode` / `chatErrInputCode` / `chatErrLLMCode` 等が main に散在
- 目標: `internal/domain/job/error_code.go` への集約 (プレフィクス定数だけ定義済み)
- 規模: S (1〜2 コミット)

**Phase 8 フロントエンド完成 (SSE 切替)**
- 場所: `use-editor-ui-state.ts:L189-200`、`chat-api.ts:L44-46`
- 内容: `waitForCodegenResult` (1.5 秒間隔ポーリング) を SSE 受信に置換
- 参照: issue #18、`implementation-order.md` フェーズ 8 ステップ 11
- 規模: S〜M

**Worker: streaming chunk 逐次 Pub/Sub publish**
- 場所: `backend/cmd/worker/main.go:L598-600` (コメント「SSE ステップで追加」)
- 内容: LLM ストリーミングレスポンスのチャンクを都度 Redis Pub/Sub に投げる処理
- 規模: S (Go 側) + M (Python worker 側)

### 1.2 product-design.md

- Section 8 (LLM / メモリ設計) が TBD のまま
- 生成コードの安全境界が「将来設計」と明記されたまま未定義
- Remotion コード生成本体の安全実行 (sandbox / preset / バリデーション) が未着手

### 1.3 chat-design.md

- SSE ステップ 11 (フロント受信切替) が未完
- worker → backend の chunk 逐次転送が TODO のまま

### 1.4 preference-design.md

- Phase 9 好み記憶 (Preference Memory) 全体
  - 完全設計済み (DB テーブル `preference_profiles` 作成済み) 以外ゼロ
  - 未実装区間:
    - Go backend: 抽出 handler / weight update / prompt injection (`internal/usecase/preference/` なし)
    - Python worker: 好み抽出パイプライン
    - Next.js API: `/preferences` CRUD ルート (OpenAPI にも未定義)
    - Frontend: Settings → Preferences ページ (`(authed)/settings/preferences/` なし)
  - 規模: L (1 週間以上)

### 1.5 progress-since-2026-04-26.md からの次の一手

| 進捗項目 | 次の一手候補 |
|---|---|
| 1. チャット → コード生成の非同期化 | SSE 切替 (Phase 8 ステップ 11) で UX 完成 |
| 2. エディタの自動保存一本化 | 競合解決・履歴 (undo / redo) の整備 |
| 3. ASR (Voxtral / Chirp 3) | 用途別自動選択ロジック、コスト計測 |
| 4. 感情検出正式版 | 推論レイテンシ計測、運用観点のチューニング |
| 5. タイムライン盛り上がり区間表示 | クリックジャンプ・編集提案連動 |
| 6. 2 段階サインアップ | E2E テスト、ボット対策 (reCAPTCHA / rate limit) |
| 7. ログイン基盤刷新 | セッション失効 UX、デバイス管理 UI |
| 8. 品質改善 (3 ラウンド) | 残課題は別途追跡 (なし or 軽微) |
| 9. 開発体制整備 | CI に backend / worker test を追加、観測性 |

---

## 2. コードベース実装ステータス

### 2.1 frontend
- SSE 受信が未実装 (ポーリング継続)
- Settings → Preferences ページ未作成
- Billing UI が開発仮置き (FIXME)
- E2E テスト (チャット / SSE / 好み関連) なし

### 2.2 backend (Go)
- `cmd/worker/main.go` が 1188 行で責務肥大 (H-R3 / H-R4 対象)
- `internal/usecase/preference/` 未作成
- `internal/observability/metrics/` が `.gitkeep` のみ
- `usage_events` / `audit_logs` への書き込みコード 0 件
- レート制限がインメモリ実装のまま

### 2.3 worker (Python)
- chunk 逐次 Pub/Sub publish が TODO
- 好み抽出パイプライン未実装
- 推論レイテンシメトリクスなし

### 2.4 横断的な TODO / FIXME
- `BillingContent.tsx:L42` FIXME 開発用 UI
- `worker/main.go:L598-600` SSE ステップで追加コメント
- `chat-api.ts:L44-46` SSE 未実装コメント

---

## 3. 品質・運用ギャップ

### 3.1 テスト
- backend / worker テストが CI ワークフローで実行されていない
- E2E (Playwright) でチャット・SSE・好み機能未カバー
- 統合テスト基盤 (testcontainers) 未導入、`integration_test.go` は手動実行

### 3.2 CI / CD
- `.github/workflows/ci-backend.yml` に `go test` ステップなし
- `.github/workflows/ci-worker.yml` に `pytest` ステップなし
- フロントの coverage は計測中

### 3.3 観測性
- Prometheus メトリクス未実装 (`metrics/.gitkeep` のみ)
- 構造化ログに相関 ID / ジョブ ID なし (`"service"` フィールドのみ)
- ジョブキュー深さ・LLM レイテンシ・ASR レイテンシの可観測性なし

### 3.4 セキュリティ
- レート制限がインメモリで再起動時消失
- 署名 URL の期限管理が分散している可能性 (要追加調査)
- `usage_events` / `audit_logs` への書き込みなしで監査証跡を残せない

### 3.5 バックアップ / DR
- MinIO オブジェクトのバックアップスクリプトなし
- Supabase DB のバックアップ方針 (デプロイ前段階だが) 未策定

---

## 4. ドキュメントギャップ

| 項目 | 状況 |
|---|---|
| `product-design.md` Section 8 (LLM/メモリ設計) | TBD のまま |
| 生成コードの安全境界 | 「将来設計」と明記されたまま未定義 |
| OpenAPI スキーマ (stream / analyze / jobs / preferences) | 実装済みルートが未定義 |
| Phase 10 (シーン検出統合) / Phase 11 (自律編集) | 設計書にフェーズ概要のみ、詳細設計なし |
| 公開ページ (利用規約・プライバシー・ステータス・お問い合わせ) | `(public)/` に about / features / pricing のみ |

---

## 5. Phase 2 (planner) への申し送り

### 優先度判断に使えそうな情報
- H-R3 / H-R4 は順序: **H-R4 → H-R3** が推奨 (定数集約 → ロジック抽出)
- SSE 切替は **worker chunk publish → Go Pub/Sub bridge → frontend SSE** の順 (依存ブロッカー)
- Phase 9 好み記憶は 3 レイヤー同時着手が必要で L 規模確定
- `usage_events` 書き込みが実装されるまで Billing UI 仕上げは後回しが合理的

### 不確実性が大きく、計画段階で判断が必要なポイント
- Phase 10 / 11 (シーン検出統合・自律編集) は詳細設計なし → ロードマップでは「将来検討」扱いでよいか
- `product-design.md` Section 8 の TBD を Phase 9 設計と統合するか別タスクにするか
- バックアップ手順策定はデプロイ準備フェーズと連動するため、本ロードマップに含めるか
- レート制限の Redis 化と H-R3 をどちらが先か (使い回す usecase 配置に影響)

### 既存パターン・規約
- エラーコード: プレフィクス分類 (`ERR_TRANSIENT_` / `ERR_PERMANENT_` / `ERR_RESOURCE_`) + `ClassifyErrorCode` がドメイン層に存在
- テスト: フロント Vitest / Go `//go:build integration` / Python pytest
- コミット: gitmoji 必須 (`feedback_gitmoji.md`)、1機能 1 コミット (`feedback_granular-commits.md`)
- API ルール: Next.js は CRUD のみ、状態遷移は Go、AI パイプラインは Python
- フロント: Server Component デフォルト、`"use client"` は hooks / ブラウザ API 使用時のみ
