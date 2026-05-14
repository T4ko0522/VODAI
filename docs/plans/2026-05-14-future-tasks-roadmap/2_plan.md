# 2_plan: 今後のタスクロードマップ

## エグゼクティブサマリ

### 全体方針
4/26〜5/12 の品質基盤整備で外部レビュー指摘を一巡させた今、次の主軸は (1) Phase 8 SSE 切替の完成で「AI 対話で編集できる」状態 (MVP γ) に到達させること、(2) backend の責務分離 (H-R3 / H-R4) で worker/main.go 1188 行の肥大を解消すること、(3) CI バックエンド/ワーカーテストで回帰保証を組み込むことの 3 軸。これらが整った M2 で Phase 9 好み記憶 (3 レイヤー L 規模) に着手し、観測性とセキュリティの本格整備を並走させる。Phase 10/11 (シーン検出統合・自律編集) は詳細設計が未着手のため M3 (将来検討) に置く。

### マイルストーン
- **M1 (次の 2 週間)** — SSE 切替完成 + backend 責務分離 + CI 強化
- **M2 (次の 1 ヶ月)** — Phase 9 好み記憶 (着手) + 観測性 + セキュリティ強化
- **M3 (将来検討)** — Phase 10/11 + 公開ページ整備 + 運用基盤

### 次の 2 週間で着手すべきタスク (M1, P0)
- T-01 Worker: LLM チャンク逐次 Pub/Sub publish
- T-02 Backend: SSE Pub/Sub bridge 動作確認・補強
- T-03 Frontend: ポーリング → SSE (EventSource) 切替
- T-04 Backend: エラーコード定数集約 (H-R4)
- T-05 Backend: worker/main.go ビジネスロジック抽出 (H-R3)
- T-06 CI: backend `go test` ステップ追加
- T-07 CI: worker `pytest` ステップ追加

P0 が同時に 7 件並ぶが、ファイル衝突を持つ T-01 / T-05 は順次実行、CI 系 (T-06 / T-07) はワークフローファイル分離で並列可、SSE 系 (T-01 → T-02 → T-03) は直列。実質「SSE シリーズ + H-R4」が前半 1 週、「H-R3 + CI 完成」が後半 1 週というシーケンスで処理する想定。

---

## マイルストーン定義

### M1: SSE 切替完成 + backend 責務分離 + CI 強化 (約 2 週間)

- **目的**: Phase 8 を完了させ、AI 対話で編集できる状態 (MVP γ) に到達する。あわせて worker/main.go の肥大を解消し、CI で backend/worker の回帰保証を入れる。
- **含まれるタスク**: T-01, T-02, T-03, T-04, T-05, T-06, T-07, T-08
- **完了条件**:
  - ユーザーがチャットを送ると、リロードしても進行中の SSE ストリームを再接続できる
  - `cmd/worker/main.go` が wiring + signal handling のみに縮退している
  - `internal/domain/job/error_code.go` にエラーコードが集約されている
  - `.github/workflows/ci-backend.yml` で `go test ./...` がパスする
  - `.github/workflows/ci-worker.yml` で `pytest -q` がパスする
  - チャット非同期化 + SSE のフローを最低 1 件カバーする Playwright E2E が green

### M2: Phase 9 好み記憶 (着手) + 観測性 + セキュリティ強化 (約 1 ヶ月、M1 完了直後から)

- **目的**: 完全設計済みの Phase 9 を 3 レイヤー (frontend / backend / worker) で着手し、運用基盤 (構造化ログ相関 ID / Prometheus / usage_events / audit_logs) を整備する。Phase 5 残りの Go 入力検証 / API テストもここで埋める。
- **含まれるタスク**: T-09, T-10, T-11, T-12, T-13, T-14, T-15, T-16, T-17, T-18, T-19, T-20, T-33, T-34
- **完了条件**:
  - Phase 9 の DB I/O (Go) と Settings ページ (frontend) が動作 (好み一覧の閲覧 / 編集 / 削除)
  - 好み抽出パイプライン (worker) のドラフトがプロンプト注入経路で 1 件以上のフィードバックを反映できる
  - 構造化ログに `request_id` / `job_id` が必ず含まれる
  - Prometheus メトリクス (HTTP / ジョブキュー深さ / LLM レイテンシ) が `/metrics` に出る
  - `usage_events` 書き込みが LLM 呼び出し / レンダー実行で実装され、Billing UI の FIXME が解消されている
  - レート制限が Redis 実装に置き換わり、再起動で消えない
  - OpenAPI スキーマに `/stream` / `/analyze*` / `/jobs/{jobId}` / `/preferences*` が定義されている

### M3: 運用基盤 + Phase 10/11 検討 + 公開ページ (将来検討)

- **目的**: 本番運用に向けた最終整備と、設計詳細が未着手の Phase 10/11 を扱う。Phase 7 唯一の未完項目 (Docker E2E) もここで消化。
- **含まれるタスク**: T-21, T-22, T-23, T-24, T-25, T-26, T-27, T-28, T-29, T-30, T-31, T-32, T-35
- **完了条件**:
  - testcontainers ベースの統合テスト基盤が CI で動く
  - MinIO / Supabase のバックアップ手順がドキュメント化されている
  - 公開ページ (Terms / Privacy / Status / Contact) が公開可能な状態
  - Phase 10 (シーン検出統合) / Phase 11 (自律編集) の詳細設計が `docs/design/` 配下に存在する

---

## タスク一覧

### T-01: Worker - LLM チャンク逐次 Pub/Sub publish
- **カテゴリ**: 機能
- **優先度**: P0
- **規模**: M (数日)
- **担当レイヤー**: backend (Go worker)
- **依存**: なし
- **マイルストーン**: M1
- **概要**: `cmd/worker/main.go:L591-600` の TODO を実装し、`executeChatUnderstandingJob` で LLM ストリーミング出力を都度 Redis Pub/Sub に publish する。現状は完了時に single payload のみ送信している。
- **完了条件**:
  - LLM 応答の chunk が `chat:{messageId}:stream` トピックに逐次 publish される
  - 既存の最終 payload 互換性 (完了通知 + 永続化済みフラグ) は維持
  - publish 失敗時のリトライ / フォールバック方針が決まっている
  - worker 単体テストで publish 呼び出しが検証されている
- **やらない場合のリスク**: SSE 切替後もチャンク逐次配信ができず、UX 改善効果が出ない。

### T-02: Backend - SSE Pub/Sub bridge 動作確認・補強
- **カテゴリ**: 機能
- **優先度**: P0
- **規模**: S (1〜2 コミット)
- **担当レイヤー**: backend
- **依存**: T-01
- **マイルストーン**: M1
- **概要**: 既に実装済みの SSE プロキシ (`chat_stream_handler.go`) が T-01 の chunk publish を正しく中継できるかを検証し、必要なら subscribe 側のタイムアウト / リトライを補強する。
- **完了条件**:
  - chunk 受信 → SSE event 変換 → クライアント送信が e2e で動く
  - subscriber 切断時の再接続 (Last-Event-ID 相当) ハンドリングが整理されている
  - integration 系の手動テスト手順が `docs/` に追記されている
- **やらない場合のリスク**: T-01 と T-03 の繋ぎが暗黙のまま残り、SSE 切替時に切り分けが困難になる。

### T-03: Frontend - ポーリング → SSE (EventSource) 切替
- **カテゴリ**: 機能
- **優先度**: P0
- **規模**: M (数日)
- **担当レイヤー**: frontend
- **依存**: T-02
- **マイルストーン**: M1
- **概要**: `chat-api.ts:L44-46` の `waitForCodegenResult()` ポーリングを `EventSource` ベースに置換。`use-editor-ui-state.ts:L189-200` の進行中状態管理と統合し、リロード時の進行中ストリーム再接続 (issue #18) を実現する。
- **完了条件**:
  - チャット送信後にポーリングが消え、SSE 受信のみで進行中 UI が描画される
  - リロードしても進行中 assistant message に再接続できる
  - SSE 切断時のフォールバック (一定回数まで再接続 → 失敗時はエラー表示) が定義されている
  - Vitest で SSE クライアントのモックテストが追加されている
- **やらない場合のリスク**: ポーリング起因の余計な API 呼び出しが残り、リロード時の状態復元 UX も改善しない。

### T-04: Backend - エラーコード定数集約 (H-R4)
- **カテゴリ**: 責務分離
- **優先度**: P0
- **規模**: S (1〜2 コミット)
- **担当レイヤー**: backend
- **依存**: なし
- **マイルストーン**: M1
- **概要**: `cmd/worker/main.go:L29,L89-97` に散在する `staleLockErrorCode` / `chatErrInputCode` / `chatErrLLMCode` / `chatErrPersistCode` / `chatErrDBCode` / `codegenErrorCode` 等を `internal/domain/job/error_code.go` に集約する。`internal/renderworker/errors.go` の体系とも整合させる。
- **完了条件**:
  - main パッケージにエラーコードリテラルが残らない
  - プレフィクス (`ERR_TRANSIENT_` / `ERR_PERMANENT_` / `ERR_RESOURCE_`) 規約に沿って分類されている
  - `ClassifyErrorCode` と一貫している
  - go test がパスする
- **やらない場合のリスク**: H-R3 のロジック抽出時に move 対象が増え、衝突が増える。

### T-05: Backend - worker/main.go ビジネスロジック抽出 (H-R3)
- **カテゴリ**: 責務分離
- **優先度**: P0
- **規模**: M (数日 〜 1 週)
- **担当レイヤー**: backend
- **依存**: T-01, T-04
- **マイルストーン**: M1
- **概要**: `cmd/worker/main.go` (1188 行) の `dispatchJobs` (L327) / `consumeResult` (L387) / `executeCodegenJob` (L511) / `executeChatUnderstandingJob` (L628) / `reapExpiredChats` (L882) を `internal/usecase/` 配下へ抽出。`cmd/worker/main.go` は wiring + signal handling + goroutine 起動のみに縮退させる。
- **完了条件**:
  - `cmd/worker/main.go` が 300 行以下に縮退している
  - 各 usecase に対する単体テストが少なくとも executor 単位で 1 件以上存在する
  - 既存の go test がパスする
  - context.Context が関数の第 1 引数で渡されており、struct にフィールドとして保持されていない
- **やらない場合のリスク**: 機能追加のたびに main.go が肥大し続け、レビュー / テストコストが累積する。

### T-06: CI - backend `go test` ステップ追加
- **カテゴリ**: 品質
- **優先度**: P0
- **規模**: S (1〜2 コミット)
- **担当レイヤー**: cross-cutting (CI)
- **依存**: なし
- **マイルストーン**: M1
- **概要**: `.github/workflows/ci-backend.yml` に `go test ./...` ステップを追加する。`//go:build integration` は除外。
- **完了条件**:
  - PR 上で `go test ./...` が自動実行される
  - ジョブの所要時間が許容範囲 (5 分以内目安)
  - 失敗時に PR が赤くなる
- **やらない場合のリスク**: backend の回帰が PR で検出できず、merge 後に発覚する。

### T-07: CI - worker `pytest` ステップ追加
- **カテゴリ**: 品質
- **優先度**: P0
- **規模**: S (1〜2 コミット)
- **担当レイヤー**: cross-cutting (CI)
- **依存**: なし
- **マイルストーン**: M1
- **概要**: `.github/workflows/ci-worker.yml` に `pytest -q` ステップを追加する。`worker/tests/` の 43 件が CI で実行される。
- **完了条件**:
  - PR 上で `pytest -q` が自動実行される
  - 重い ML モデル DL を伴うテストはマーカで除外する方針が決まっている
  - 失敗時に PR が赤くなる
- **やらない場合のリスク**: worker の回帰が PR で検出できない。

### T-08: E2E - チャット非同期化 + SSE 切替の最小カバレッジ
- **カテゴリ**: 品質
- **優先度**: P1
- **規模**: M (数日)
- **担当レイヤー**: frontend
- **依存**: T-03
- **マイルストーン**: M1
- **概要**: チャット送信 → assistant pending 表示 → SSE chunk 受信 → 完了表示 → リロード再接続のフローを Playwright で 1 シナリオカバーする。
- **完了条件**:
  - `frontend/e2e/` に chat-sse スペックが追加されている
  - CI で安定して green
  - LLM 応答はモックまたは fixture で固定
- **やらない場合のリスク**: SSE 切替後の回帰検知ができず、再導入時に気づけない。

### T-09: Phase 9 (Go) - preference repository / usecase 骨格
- **カテゴリ**: 機能
- **優先度**: P1
- **規模**: M (数日)
- **担当レイヤー**: backend
- **依存**: T-05
- **マイルストーン**: M2
- **概要**: `internal/usecase/preference/` を新設し、`preference_profiles` の CRUD と weight 更新ロジックを実装する。`internal/infra/db/postgres/preference_repo.go` も合わせて作る。
- **完了条件**:
  - 取得 / 作成 / 更新 / 削除 / weight 更新 の各 usecase に単体テストがある
  - RLS 経由で他ユーザの好みが見えないことを確認するテストがある
  - context が第 1 引数で渡されている
- **やらない場合のリスク**: Phase 9 全体の基盤が無く、frontend / worker のタスクが立てられない。

### T-10: Phase 9 (Go) - LLM プロンプト注入
- **カテゴリ**: 機能
- **優先度**: P1
- **規模**: S
- **担当レイヤー**: backend
- **依存**: T-09
- **マイルストーン**: M2
- **概要**: チャット理解 / コード生成 LLM 呼び出し前に `preference_profiles` を取得しプロンプトに埋め込む。
- **完了条件**:
  - LLM 呼び出し直前の preference fetch がテストでスタブ化できる
  - 好み件数 0 件のときも壊れない
  - プロンプトテンプレートが `docs/design/preference-design.md` と整合している
- **やらない場合のリスク**: 好みデータが UI で蓄積されてもモデル出力に反映されない。

### T-11: Phase 9 (Next.js) - `/preferences` CRUD ルート
- **カテゴリ**: 機能
- **優先度**: P1
- **規模**: S
- **担当レイヤー**: frontend (Next.js Backend)
- **依存**: T-09
- **マイルストーン**: M2
- **概要**: `app/api/v1/preferences/route.ts` 等の CRUD プロキシを追加。`.claude/rules/nextjs_backend.md` の「CRUD だけ」原則を遵守。
- **完了条件**:
  - GET / POST / PATCH / DELETE が動く
  - Zod スキーマで入出力が固定されている
  - Vitest で route テストが追加されている
- **やらない場合のリスク**: Settings UI から呼ぶ口がない。

### T-12: Phase 9 (Frontend) - Settings → Preferences ページ
- **カテゴリ**: 機能
- **優先度**: P1
- **規模**: M
- **担当レイヤー**: frontend
- **依存**: T-11
- **マイルストーン**: M2
- **概要**: `app/(authed)/settings/preferences/page.tsx` を新設。好み一覧 / 個別の有効化トグル / weight 表示 / 削除を実装する。
- **完了条件**:
  - サーバコンポーネントをデフォルトとし、フォームのみクライアント分離
  - 空状態 / loading / error の描画分岐が固定化されている
  - Playwright で閲覧 / 削除フローがカバーされている
- **やらない場合のリスク**: ユーザが自分の好みを確認できず、誤って蓄積された情報を制御できない。

### T-13: Phase 9 (Worker) - 好み抽出パイプライン (ドラフト)
- **カテゴリ**: 機能
- **優先度**: P1
- **規模**: L (1 週間以上)
- **担当レイヤー**: worker (Python)
- **依存**: T-09
- **マイルストーン**: M2 着手 / M3 完了
- **概要**: 会話履歴 / 採択拒否ログから好みを抽出するパイプラインを実装。Go 側に結果を渡し `preference_profiles` を更新する。
- **完了条件**:
  - ドラフトとして 1 種類以上のソース (例: chat) から抽出できる
  - pytest で抽出ロジックのユニットテストが緑
  - Go の weight 更新 usecase と連携できる契約が定まっている
- **やらない場合のリスク**: Phase 9 が UI 上だけの仕組みに留まり、自動学習にならない。

### T-14: 観測性 - 構造化ログ相関 ID 統合
- **カテゴリ**: 観測性
- **優先度**: P1
- **規模**: M
- **担当レイヤー**: backend
- **依存**: T-05
- **マイルストーン**: M2
- **概要**: `logger.go:26` で `service` フィールドのみだったログに `request_id` / `job_id` / `user_id` / `duration_ms` を統一付与。HTTP middleware と worker dispatcher の両方で相関 ID を伝播。
- **完了条件**:
  - すべての INFO 以上ログに `request_id` または `job_id` のどちらかが付く
  - context 経由でロガーを受け取る統一パターンが README に追記されている
  - go test がパスする
- **やらない場合のリスク**: 障害解析時にログを横断できず、原因切り分けが長引く。

### T-15: 観測性 - Prometheus メトリクス実装
- **カテゴリ**: 観測性
- **優先度**: P1
- **規模**: M
- **担当レイヤー**: backend
- **依存**: T-14
- **マイルストーン**: M2
- **概要**: `internal/observability/metrics/` (現状 .gitkeep のみ) に HTTP / ジョブキュー深さ / LLM レイテンシ / レンダー時間 / 認証失敗カウンタのメトリクスを実装し `/metrics` で公開。
- **完了条件**:
  - 5 種類以上の代表メトリクスが収集される (HTTP / ジョブキュー深さ / LLM レイテンシ / レンダー時間 / 認証失敗カウンタ)
  - `implementation-order.md` Phase 5 残り「認証失敗を WARN ログ + メトリクス反映」が解消されている (既存 WARN ログとカウンタが連動)
  - `/metrics` が SERVICE_TOKEN ないし内部ネットワーク限定で公開される
  - メトリクス命名が `vodai_<subsystem>_<name>` 規約に揃っている
- **やらない場合のリスク**: ジョブキュー深さ / レイテンシ悪化を計測できず、本番運用前の余裕度が見えない。

### T-16: 観測性 - usage_events / audit_logs 書き込み
- **カテゴリ**: 機能 / 観測性
- **優先度**: P1
- **規模**: M
- **担当レイヤー**: backend
- **依存**: T-14
- **マイルストーン**: M2
- **概要**: LLM 呼び出し / レンダー実行 / ASR 実行で `usage_events` テーブルへの書き込みと、認証 / 重要 CRUD / 署名 URL 発行で `audit_logs` への書き込みを実装。テーブルは作成済みだが書き込みコードが 0 件。
- **完了条件**:
  - `usage_events`: 3 種類以上のイベントタイプ (llm / render / asr) が書き込まれる
  - `audit_logs`: 認証成功失敗 / プロジェクト CRUD / 署名 URL 発行で書き込まれる
  - エラー時にユーザ操作を阻害しない (非同期 / best-effort)
  - 書き込み量計測テストがある
- **やらない場合のリスク**: 利用量 / コストの監査証跡が残らず、本番運用前提を満たさない。

### T-17: 機能 - Billing UI の本実装 (FIXME 解消)
- **カテゴリ**: 機能
- **優先度**: P2
- **規模**: S
- **担当レイヤー**: frontend
- **依存**: T-16
- **マイルストーン**: M2
- **概要**: `BillingContent.tsx:L42` の FIXME 仮置きを `usage_events` 集計結果に置換。
- **完了条件**:
  - 過去 N 日分の利用量集計が表示される
  - FIXME コメントが消える
  - 値が 0 件のときも壊れない
- **やらない場合のリスク**: 開発仮置き UI が残り続け、誤解を生む。

### T-18: セキュリティ - レート制限 Redis 化
- **カテゴリ**: セキュリティ
- **優先度**: P1
- **規模**: M
- **担当レイヤー**: backend
- **依存**: T-05
- **マイルストーン**: M2
- **概要**: 認証以外のエンドポイント (LLM / エクスポート) に対し、現状のインメモリ sliding-window を Redis ベースに置き換える。
- **完了条件**:
  - 再起動でリミットが消えない
  - 認証エンドポイントとの設定を共通の rate limit usecase で扱う
  - 統合テストで複数インスタンス想定のレート確認が green
- **やらない場合のリスク**: マルチインスタンス時に制限が穴あきになる。デプロイ前提を満たさない。

### T-19: ドキュメント - OpenAPI スキーマ補完
- **カテゴリ**: ドキュメント
- **優先度**: P1
- **規模**: S
- **担当レイヤー**: cross-cutting
- **依存**: T-03, T-11
- **マイルストーン**: M2
- **概要**: `openapi/public/v1/openapi.yaml` に欠落している `/stream` / `/analyze*` / `/jobs/{jobId}` / `/preferences*` を追加。
- **完了条件**:
  - 4 エンドポイント群が定義されている
  - `pnpm --dir frontend generate:types` が成功する
  - 自動生成された型が実装と一致している
- **やらない場合のリスク**: スキーマと実装の乖離が広がり、型自動生成の利点が損なわれる。

### T-20: ドキュメント - design 同期 (chat / preference / order)
- **カテゴリ**: ドキュメント
- **優先度**: P1
- **規模**: S
- **担当レイヤー**: cross-cutting
- **依存**: T-03, T-09, T-13
- **マイルストーン**: M2
- **概要**: SSE 切替完了と Phase 9 着手に合わせて `chat-design.md` / `preference-design.md` / `implementation-order.md` を最新状態に同期。
- **完了条件**:
  - 各ドキュメントの「最終同期」日付が更新されている
  - 進行中 / 残タスクが現状と一致している
  - 完了/進行中チェックボックスが reflect されている
- **やらない場合のリスク**: ドキュメントが古くなりレビューや判断材料として機能しない。

### T-21: 品質 - testcontainers 導入と統合テスト基盤
- **カテゴリ**: 品質
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: backend (cross-cutting)
- **依存**: T-06
- **マイルストーン**: M3
- **概要**: `backend/internal/infra/redis/integration_test.go` などの `//go:build integration` を testcontainers で CI 実行可能にする。
- **完了条件**:
  - Redis / Postgres / MinIO を testcontainers で起動できる
  - CI ワークフローで integration job が並列実行される (PR には参考表示、main には必須)
- **やらない場合のリスク**: 統合テストが手動依存のままで、CI 自動化が片肺になる。

### T-22: 機能 - エディタ自動保存の競合解決 + Undo/Redo 整備
- **カテゴリ**: 機能
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: frontend
- **依存**: なし
- **マイルストーン**: M3
- **概要**: 自動保存一本化後の「複数タブ書き込みの競合」「Undo/Redo の永続化境界」を整備する。
- **完了条件**:
  - 同一プロジェクトの 2 タブ同時編集で last-writer-wins ではない解決が定義されている
  - Undo/Redo の境界 (どの操作までを 1 ステップとするか) が文書化されている
- **やらない場合のリスク**: 自動保存依存後に競合発生時のロスが顕在化する。

### T-23: 機能 - ASR 用途別自動選択 + コスト計測
- **カテゴリ**: 機能
- **優先度**: P2
- **規模**: S
- **担当レイヤー**: worker
- **依存**: T-16
- **マイルストーン**: M3
- **概要**: Voxtral / Chirp 3 の用途別自動選択ロジックと、`usage_events` への ASR コスト記録を追加する。
- **完了条件**:
  - 選択ロジックが pytest で再現可能
  - usage_events に provider / duration / cost が残る
- **やらない場合のリスク**: モデル切替がユーザ任せのままで、コスト最適化の起点が無い。

### T-24: 観測性 - 感情検出 / ASR レイテンシ計測
- **カテゴリ**: 観測性
- **優先度**: P2
- **規模**: S
- **担当レイヤー**: worker
- **依存**: T-15
- **マイルストーン**: M3
- **概要**: 正式版に昇格した感情検出 / ASR のレイテンシをメトリクスに出す。
- **完了条件**:
  - p50 / p95 が Prometheus に出る
  - ジョブ単位でも計測できる (job_id ラベル)
- **やらない場合のリスク**: 推論コストの実態把握が遅れる。

### T-25: 機能 - タイムライン盛り上がり区間クリックジャンプ + 編集提案連動
- **カテゴリ**: 機能
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: frontend
- **依存**: T-22
- **マイルストーン**: M3
- **概要**: 盛り上がり区間の表示にクリック → タイムシークと、AI 編集提案を盛り上がり区間に連動させる UX。
- **完了条件**:
  - クリックでカーソルが対応位置に飛ぶ
  - 盛り上がり区間を引数とするチャットプロンプトテンプレートが用意されている
- **やらない場合のリスク**: 可視化が「見るだけ」で終わり編集体験に効かない。

### T-26: 認証 - 2 段階サインアップ E2E + ボット対策
- **カテゴリ**: セキュリティ
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: frontend (cross-cutting)
- **依存**: T-18
- **マイルストーン**: M3
- **概要**: メール認証 → パスワード設定の 2 段階フローを Playwright でカバーし、reCAPTCHA / レート制限を追加する。
- **完了条件**:
  - 2 段階フローの E2E が green
  - reCAPTCHA トークン検証が backend で行われている
- **やらない場合のリスク**: ボット登録が増えた際に手動対応が必要になる。

### T-27: 認証 - セッション失効 UX + デバイス管理 UI
- **カテゴリ**: 機能 / セキュリティ
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: frontend
- **依存**: T-26
- **マイルストーン**: M3
- **概要**: セッション失効時のユーザ通知 UX と、Settings 配下のデバイス管理ページを実装。
- **完了条件**:
  - セッション失効を検知したら強制リダイレクト + メッセージ表示
  - 自分のセッション一覧と個別 revoke が動く
- **やらない場合のリスク**: 不審なログイン時にユーザ側で切断する手段が無い。

### T-28: 運用 - バックアップ手順策定 (MinIO / Supabase)
- **カテゴリ**: 運用
- **優先度**: P2
- **規模**: S
- **担当レイヤー**: cross-cutting
- **依存**: なし
- **マイルストーン**: M3
- **概要**: MinIO オブジェクトと Supabase DB のバックアップ手順 (頻度 / 保管 / 復元検証) を `docs/operations/` 配下に整備。
- **完了条件**:
  - バックアップ / 復元の手順書が存在する
  - 復元の dry-run が 1 回実行できている
- **やらない場合のリスク**: デプロイ後の障害でデータロス時に復旧不能。

### T-29: ドキュメント - product-design.md Section 8 (LLM / メモリ設計) 起草
- **カテゴリ**: ドキュメント
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: cross-cutting
- **依存**: T-09, T-13
- **マイルストーン**: M3
- **概要**: TBD のまま放置されている Section 8 を Phase 9 実装後の現実に合わせて書き起こす。生成コードの安全境界 (sandbox / preset / バリデーション) もここで扱う。
- **完了条件**:
  - Section 8 に「採用した設計」「代替案」「安全境界」が記載されている
  - Phase 9 実装と齟齬がない
- **やらない場合のリスク**: 設計のソース・オブ・トゥルースが欠落し続ける。

### T-30: 公開ページ整備 (Terms / Privacy / Status / Contact)
- **カテゴリ**: ドキュメント / 機能
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: frontend
- **依存**: T-28
- **マイルストーン**: M3
- **概要**: `(public)/` 配下に Terms / Privacy / Status / Contact を追加。デプロイ前に必要な公開コンテンツを揃える。
- **完了条件**:
  - 4 ページが Server Component で静的生成される
  - Status ページは Prometheus / ジョブキュー深さの簡易表示
- **やらない場合のリスク**: 公開時に法的要件を満たさない。

### T-31: 設計 - Phase 10 (シーン検出統合) 詳細設計
- **カテゴリ**: ドキュメント
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: cross-cutting
- **依存**: T-29
- **マイルストーン**: M3
- **概要**: フェーズ概要しかない Phase 10 を `docs/design/scene-integration-design.md` として書き起こす。
- **完了条件**:
  - データフロー / API 契約 / UI ワイヤーが定義されている
- **やらない場合のリスク**: 実装に着手する判断材料がない。

### T-32: 設計 - Phase 11 (自律編集) 詳細設計
- **カテゴリ**: ドキュメント
- **優先度**: P2
- **規模**: L
- **担当レイヤー**: cross-cutting
- **依存**: T-31
- **マイルストーン**: M3
- **概要**: 「メモリを使った自律編集」のゴール / 安全境界 / UX を `docs/design/autonomous-editing-design.md` として書き起こす。
- **完了条件**:
  - 自律編集の停止条件・ロールバックポリシー・人間レビュー境界が言語化されている
- **やらない場合のリスク**: 本来のプロダクト目標が「いつか」のままで具体化されない。

### T-33: Backend - type ごとの input スキーマ検証 (Go 側)
- **カテゴリ**: 品質 / セキュリティ
- **優先度**: P1
- **規模**: S (1〜2 コミット)
- **担当レイヤー**: backend
- **依存**: T-05
- **マイルストーン**: M2
- **概要**: `implementation-order.md` Phase 5 残り。現状フロント Zod のみで Go 側は型デコードに留まる。type (render / plan / codegen / analyze / chat_understanding) ごとの input スキーマ検証を Go ハンドラ層に追加する。
- **完了条件**:
  - 各 type の必須フィールド / 範囲 / 列挙値が検証される
  - 検証失敗時に `ERR_PERMANENT_*` 系で 4xx を返す
  - 単体テストで境界値ケースをカバー
- **やらない場合のリスク**: フロント Zod をバイパスした不正リクエストで Go 側が落ちる、または DB 整合性が壊れる。

### T-34: Backend - API テスト (入力検証 / 正常系)
- **カテゴリ**: 品質
- **優先度**: P1
- **規模**: M (数日)
- **担当レイヤー**: backend
- **依存**: T-06, T-33
- **マイルストーン**: M2
- **概要**: `implementation-order.md` Phase 5 残り。現状は `auth_middleware_test.go` のみ。route ハンドラの正常系 / 入力検証 / エラー応答をカバーするテストを `internal/app/api/` 配下に追加する。
- **完了条件**:
  - 主要エンドポイント (render / plan / codegen / chat / conversations / preferences) に正常系テストが 1 件以上
  - T-33 で追加した入力検証の境界値ケースがテストされている
  - CI (T-06) で実行される
- **やらない場合のリスク**: T-06 で `go test` を回しても route 層の回帰が検出できない。

### T-35: 運用 - Go → Python → MinIO の Docker E2E 連携テスト
- **カテゴリ**: 品質 / 運用
- **優先度**: P2
- **規模**: M
- **担当レイヤー**: cross-cutting
- **依存**: T-07, T-21
- **マイルストーン**: M3
- **概要**: `implementation-order.md` Phase 7 唯一の未完項目。docker-compose で実際に Redis / MinIO / backend / worker を起動し、Go → Python → MinIO の連携を E2E で確認する。testcontainers (T-21) は backend 単体のための統合基盤で、本タスクはサービス横断の実物起動テスト。
- **完了条件**:
  - `just` レシピで docker-compose 起動 → analyze ジョブ投入 → MinIO に解析結果が保存されることが確認できる
  - 手順が `docs/operations/` または `docs/implementation/` に記載されている
  - CI への組み込みは optional (ローカルでの再現可能性が最優先)
- **やらない場合のリスク**: Phase 7 の「実動作」が未確認のままで、デプロイ時に初遭遇するリスクが残る。

---

## 依存関係 DAG

```mermaid
graph LR
  subgraph M1["M1: SSE 切替 + 責務分離 + CI"]
    T01["T-01 worker chunk publish"]
    T02["T-02 SSE bridge verify"]
    T03["T-03 frontend SSE"]
    T04["T-04 H-R4 error codes"]
    T05["T-05 H-R3 logic extract"]
    T06["T-06 CI go test"]
    T07["T-07 CI pytest"]
    T08["T-08 E2E chat-sse"]
  end

  subgraph M2["M2: Phase 9 着手 + 観測性 + セキュリティ"]
    T09["T-09 preference repo/usecase"]
    T10["T-10 LLM prompt injection"]
    T11["T-11 /preferences CRUD"]
    T12["T-12 Settings page"]
    T13["T-13 worker extract pipeline"]
    T14["T-14 structured log corr-id"]
    T15["T-15 Prometheus"]
    T16["T-16 usage_events/audit_logs"]
    T17["T-17 Billing UI"]
    T18["T-18 rate limit Redis"]
    T19["T-19 OpenAPI complete"]
    T20["T-20 design sync"]
    T33["T-33 Go input schema"]
    T34["T-34 Go API test"]
  end

  subgraph M3["M3: 運用 + Phase 10/11"]
    T21["T-21 testcontainers"]
    T22["T-22 autosave conflict"]
    T23["T-23 ASR auto-select"]
    T24["T-24 emotion/ASR latency"]
    T25["T-25 timeline click jump"]
    T26["T-26 2-step signup E2E"]
    T27["T-27 session mgmt UI"]
    T28["T-28 backup"]
    T29["T-29 Section 8"]
    T30["T-30 public pages"]
    T31["T-31 Phase 10 design"]
    T32["T-32 Phase 11 design"]
    T35["T-35 Docker E2E"]
  end

  T01 --> T02 --> T03 --> T08
  T03 --> T19
  T04 --> T05
  T01 --> T05
  T05 --> T09
  T09 --> T10
  T09 --> T11 --> T12
  T09 --> T13
  T05 --> T14 --> T15
  T14 --> T16 --> T17
  T05 --> T18
  T11 --> T19
  T03 --> T20
  T09 --> T20
  T13 --> T20
  T06 --> T21
  T15 --> T24
  T16 --> T23
  T22 --> T25
  T18 --> T26 --> T27
  T28 --> T30
  T09 --> T29
  T13 --> T29
  T29 --> T31 --> T32
  T05 --> T33 --> T34
  T06 --> T34
  T07 --> T35
  T21 --> T35
```

### 並列可能ストリーム
- SSE 系 (T-01 → T-02 → T-03 → T-08) と CI 系 (T-06, T-07) と H-R4 (T-04) は触るファイルが分かれるため M1 内で並列可。
- T-01 と T-05 (H-R3) は同じ `cmd/worker/main.go` を触るため**順次必須**。
- M2 では Phase 9 の Go (T-09 → T-10 / T-11) と Worker (T-13) と観測性 (T-14 → T-15 / T-16) が独立ストリームで並列可能。
- M3 は基本独立タスクが多く、優先度の高いものから着手で OK。

---

## 時間軸別優先タスク

### 次の 2 週間 (P0)
- **前半 1 週**: T-04 (H-R4 集約) → T-01 (worker chunk publish) を並列着手。T-06 / T-07 (CI ステップ追加) も独立して進める。
- **後半 1 週**: T-02 (SSE bridge 動作確認) → T-03 (frontend SSE 切替) → T-05 (H-R3 抽出)。T-08 (E2E) は T-03 完了後に着手。
- 補足: T-01 と T-05 はファイル衝突するため必ず T-01 を完了させてから T-05 に着手する。

### 次の 1 ヶ月 (M1 完了タスクに加え P1)
- Phase 9 着手: T-09 → T-10, T-11 → T-12, T-13 (worker は M3 にまたぐ前提)
- 観測性: T-14 → T-15, T-16 → T-17
- セキュリティ: T-18
- ドキュメント: T-19, T-20
- バックエンド品質: T-33 (Go input schema 検証) → T-34 (Go API テスト)

### 将来検討 (P2)
- T-21 testcontainers
- T-22 自動保存競合解決
- T-23 ASR 自動選択
- T-24 感情検出 / ASR レイテンシ
- T-25 タイムライン UX
- T-26, T-27 認証 UX
- T-28 バックアップ
- T-29 Section 8 設計
- T-30 公開ページ
- T-31, T-32 Phase 10/11 詳細設計
- T-35 Docker E2E 連携テスト

---

## Out of scope (本ロードマップでは扱わない)

- ビジネス面 (ユーザー獲得 / マネタイズ / 価格戦略)
- Phase 10/11 の**実装**着手 (詳細設計のみ M3 対象)
- 既にクローズ済みのタスクの再評価
- `.env` ファイルの直接編集 (ユーザー管理領域)
- 既存決定済み事項 (Worker アーキテクチャ / プレビュー描画リアーキ) の再設計
- Remotion コード生成の sandbox / 安全境界の**実装** (T-29 で設計を確定させた後に別ロードマップ)

---

## トレードオフ / 判断ポイント

User Gate で確認したい項目 (5 件):

1. **Phase 10/11 (シーン検出統合・自律編集) の扱い** — 本ロードマップでは M3 で「詳細設計のみ」(T-31, T-32) に留めている。設計だけでなく実装着手も視野に入れる場合、M2 後半のリソース配分を変更する必要がある。
2. **`product-design.md` Section 8 (TBD) の扱い** — 本案は Phase 9 実装後にまとめて書き直す前提 (T-29) で M3 配置。Phase 9 着手前に先に Section 8 をフィックスする方針なら、T-29 を M2 前半に前倒しする。
3. **バックアップ手順策定 (T-28) の扱い** — 本案ではデプロイ準備として M3 に置いた。デプロイ準備フェーズが別ロードマップで立つなら本ロードマップから外す選択もある。
4. **レート制限 Redis 化 (T-18) と H-R3 (T-05) の順序** — 本案は H-R3 完了後にレート制限を usecase 層に置く前提 (T-18 が T-05 に依存)。H-R3 を待たずに先にレート制限を Redis 化する場合、後から usecase 配置に moveが発生する点を許容する。
5. **M1 内の順序: SSE シリーズ と H-R3 のどちらを先に置くか** — どちらも `cmd/worker/main.go` を触るため並列不可。本案は「SSE シリーズで動くものを先に出す → H-R3 で整理」の順 (T-01 → T-05) を採用。逆にした場合、H-R3 完了後にきれいになった usecase 構造の上で SSE chunk publish を実装できるが、SSE 切替の体感価値到達が遅れる。

その他の判断保留:

- Phase 9 (T-09 〜 T-13) は L 規模のため M2 では「**着手**」までを目標とし、worker 抽出 (T-13) の完了は M3 にまたがる可能性が高い。これを許容する前提で計画している。
- T-13 (worker 好み抽出) のドラフトは `source: chat` のみをスコープにしている。`preference-design.md` の `source: accept_reject` (採択/却下ログからの学習経路) は M3 で別タスク化する想定だが、Phase 9 価値最大化のために M2 内に同梱するかは User Gate で判断したい。
- 既存メモリ `[[project_worker-architecture]]` (Redis BRPOP / LLM Go 集約 / MinIO 保存) と `[[project_preview-rendering-redesign]]` (inputProps 駆動) を変更する必要はなく、本ロードマップは両決定を前提として組まれている。
