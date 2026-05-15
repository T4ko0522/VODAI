# ドキュメント変更要旨

## 構成案

### 1. `docs/design/chat-design.md`

M1a (T-01a) でドキュメント化された §9 SSE Event Contract は「chat 理解 1 フェーズ」の単一 EventSource を前提として書かれている。M1b (案 B 統合 SSE 採用) により、**同一 SSE 接続で chat 理解 → codegen → 完了までを fall-through 受信**するモデルに変わるため、以下の節を追加・更新する。

#### §2.2 / §2.3 フロー (更新)

- 現状フロー図は codegen 完了後の polling 取得経路を含む形になっている。M1b で polling が廃止されるため、1 本の EventSource 完結フローに書き換える。
- 「`waitForCodegenResult` (ポーリング)」の記述を削除し、`GET /jobs/{codegenJobId}/codegen` の **1 回取得** (最終成果物の取得) との違いを明示する。
- フロー図に codegen phase の SSE event (`meta{phase:chat_understanding_done}` → `done{phase:codegen_done}`) を追加する。

#### §8 レスポンスフォーマット (更新)

現行の `event: meta` / `event: done` の data 例に `phase` キーを含む Metadata payload の代表パターンを追記する:

- `chat_reply` / `needs_clarification` 完了時 → `done{phase:"chat_done"}`
- `code_request` chat 完了時 → `meta{phase:"chat_understanding_done", codegen_job_id:"..."}`
- codegen 完了時 → `done{phase:"codegen_done", codegen_job_id:"..."}`
- いずれかのフェーズで失敗 → `failed{phase:"chat_failed" | "codegen_failed" | "codegen_enqueue_failed"}`
- codegen enqueue 失敗 (ジョブ自体が作られなかった場合) → `failed{phase:"codegen_enqueue_failed", error:"..."}`

#### §9 SSE Event Contract (更新)

M1a で確定した §9.1〜9.8 を以下の節に更新・追記する。

**§9.3 Metadata phase 規約 (新規追加)**

`metadata` フィールドの `phase` キーは統合 SSE の phase を識別する唯一の手がかり。chat 理解完了 / codegen 完了などの事実はすべて `phase` で判断し、`ChatEvent` 構造体に新フィールドは追加しない。

確定した `phase` 値の一覧表を掲載する:

| phase | event 種別 | 送信者 | 意味 |
|---|---|---|---|
| `chat_done` | done | chat executor | chat_reply / needs_clarification の正常終了 (= 全体終端) |
| `chat_understanding_done` | meta | chat executor | code_request 時の chat phase 完了。SSE は継続、codegen phase に移行 |
| `codegen_started` | meta | codegen executor (optional) | codegen phase 開始。UI で「コード生成中」表示に切り替えるヒント |
| `codegen_done` | done | result consumer | codegen 正常終了 (= 全体終端)。成果物は別 GET で取得 |
| `chat_failed` | failed | chat executor | chat phase の異常終了 (= 全体終端) |
| `codegen_failed` | failed | result consumer | codegen phase の異常終了 (= 全体終端) |
| `codegen_enqueue_failed` | failed | SSE handler | codegen ジョブ enqueue 失敗 (= 全体終端)。silent failure の明示的報告 |

**不変条件 (invariant)**:

- `event: done` を受信した時点で、DB の状態 (`chat_messages.status` または `render_jobs.status`) は確定済みであることを保証する。フロントが直後に `GET /jobs/{codegenJobId}/codegen` を呼んでも必ず 200 が返る。
- `event: done` または `event: failed` は全フェーズの終端を意味する。中継 handler はこれらを受信したら接続を close する。`metadata.phase` はクライアント側の UI 振り分けにのみ使い、handler の close 判定には使わない。
- SSE は **at-most-once** 保証 (Last-Event-ID 非対応、Redis Pub/Sub の特性による)。再接続後の chunk は欠落しうる。完了・失敗の終端 event はリロード時の DB リチェックで必ず補完される。

**§9.4 Polling 廃止の定義 (新規追加)**

M1b 完了後に廃止されるのは**状態のループ取得 (繰り返し fetch)**。`waitForCodegenResult` がこれに該当し、M1b で完全削除される。

「1 回だけ取得する」の `fetchCodegenResult` (`GET /api/v1/jobs/{codegenJobId}/codegen`) は廃止対象に含まれない。これは Pub/Sub に数十 KB の JSON ペイロードを載せないための設計判断であり、ポーリングではない。

**§9.5 再接続時の状態復元 (更新)**

M1a で定義した best effort 方針に、codegen phase を含む状態復元を追加する。リロード時の動作を読者向けに整理した表:

| リロード時点のチャット状態 | codegen 状態 | ユーザーに見える動作 |
|---|---|---|
| chat 理解中 | — | 再接続後、chat phase の続きから受信 |
| chat 完了・codegen 進行中 | queued / running 等 | 再接続後、codegen phase の続き (完了通知) を受信 |
| chat 完了・codegen 完了 | done | 即座に `done{phase:codegen_done}` が返り、成果物取得へ |
| chat 完了・codegen 失敗 | failed 等 | 即座に `failed{phase:codegen_failed}` が返る |
| chat 完了・codegen enqueue 失敗 | (ジョブなし) | 即座に `failed{phase:codegen_enqueue_failed}` が返る |
| chat 失敗 | — | 即座に `failed{phase:chat_failed}` が返る |

**§9.6 初回フラッシュタイムアウト (更新)**

M1a では `sseInitialFlushTimeout = 5 分` だったが、M1b で統合 SSE 化したことにより chat + codegen の両フェーズを合算する必要がある。タイムアウトを **10 分** に延長する。

理由: chat 理解フェーズ (最大 60s × retry 1 回 = 120s) + codegen フェーズ (最大 120s × retry 1 回 = 240s) の合算で約 6 分になるため、余裕を持って 10 分に設定する。

**§9.7 feature flag `NEXT_PUBLIC_SSE_ENABLED` (新規追加)**

SSE 受信への切り替えは `NEXT_PUBLIC_SSE_ENABLED` 環境変数で制御できる。この flag が無効の場合、フロントエンドは従来のポーリング方式に fallback する (段階的移行・不具合発生時の切り戻し用)。本番利用時はこの flag を有効にして polling を完全廃止する。

---

### 2. `docs/implementation/implementation-order.md`

M1b の実装完了を反映する。

#### Phase 8 進捗 (更新)

現在「残タスク」に分類されている以下の項目を完了済みに移動する (impl 完了後に最終確認):

- Worker: chat_understanding executor での LLM 出力チャンクの逐次 Pub/Sub publish (T-01b)
- Frontend: ポーリングから SSE (`EventSource`) への切り替え + リロード再接続 (T-03)
- SSE bridge の 8 ケース recheck マシン (T-02)
- chat executor の `internal/usecase/chat/` への抽出 (T-05a)
- E2E Playwright シナリオ 3 本 (T-08)

#### Phase 8 残タスク (更新)

M1b 完了後も残るタスクがあれば明示する (現時点は未確定 → impl 確認後に補正)。

---

## 反映先

| ファイル | 種別 | 概要 |
|---|---|---|
| `docs/design/chat-design.md` | 更新 | §2.2/2.3 フロー図の統合 SSE 化 + §8 Metadata phase 例の追加 + §9 の Metadata 規約・不変条件・polling 廃止定義・リロード時状態復元表・タイムアウト延長・feature flag を追加 |
| `docs/implementation/implementation-order.md` | 更新 | Phase 8 の T-01b / T-02 / T-03 / T-05a / T-08 を完了済みに移動 |

---

## サンプル動作確認

Step 2 (実反映) で実施予定。確認項目:

- `event: meta{phase:"chat_understanding_done"}` の受信後、接続が close されずに `event: done{phase:"codegen_done"}` まで流れることを E2E で確認
- リロード再接続後に codegen 完了済みのケースで即座に `done` が返ることを確認
- `NEXT_PUBLIC_SSE_ENABLED=false` に設定した場合にポーリングへ fallback することを確認

---

## 補足

- **Step 1 完了 / Step 2 は impl 完了待ち**: 本ファイルは構成案のみ。実ドキュメントへの反映 (chat-design.md / implementation-order.md の本文編集・コミット) は at-implementer の `3_impl.md` 完了通知を受けてから行う。
- **phase 名・エラー文言の最終確認**: impl 側でコード実装後に phase 名が変わる可能性がある。Step 2 実施時に `3_impl.md` との照合を必ず行い、構成案と差異があれば本ファイルを補正してから実ドキュメントに反映する。
- **M1a §9 との差分整理**: M1a で確定した §9.1〜9.8 はそのまま維持し、M1b で追加される内容 (Metadata phase 規約 / polling 廃止定義 / リロード状態復元表 / タイムアウト延長 / feature flag) を新規節または既存節の追記として加える。既存の §9.1〜9.8 の節番号は M1b の追加分を吸収できるように §9.9 以降を追加するか、または §9.3 の後に挿入するかは impl 確認後に決定する。
- **写経の境界**: chat-design.md に書くのは「何ができ何ができないか」の外部仕様。`extractCodegenJobID` / `publishCodegenLifecycleToChat` などの内部関数名、Go interface 定義、TDD ステップはドキュメントに含めない。8 ケース recheck マシンは「リロード時のユーザー観点の動作表」として抽象化する。
- **`codegen_started` は optional**: codegen phase 開始通知 (`meta{phase:codegen_started}`) は UI の progressive 表示用であり、実装次第では emit されない場合もある。設計書では「optional」と明記する。

---

## Step 2 実反映ログ (2026-05-15)

`3_impl.md` 完了通知を受けて実ドキュメントへの反映を実施した。

### 構成案との差分

| 構成案 | 実反映での調整 |
|---|---|
| §9.1〜9.8 の節番号追加 | M1a 時点の §9 は単一節の箇条書きだったため、§9.1〜9.8 に全面再構成 (節番号の付番方式は実態に合わせて決定) |
| phase 名の確認 | `3_impl.md` と一致。構成案との差異なし |
| recheck ケース数 | 構成案の 7 ケースから `codegen stale` を追加した 8 ケースに変更 (T-02 実装準拠) |
| リロード状態復元表 | 構成案 6 行 → 実反映 6 行 (行数は同一、codegen stale ケースは recheck マシン内部で処理されるため表に出さない) |

### コミット一覧

| SHA | ファイル | 内容 |
|---|---|---|
| `eb1168a` | `docs/design/chat-design.md` | §2.2/2.3 フロー図更新 + §8 レスポンス例 5 パターン + §9 SSE 規約を §9.1〜9.8 に拡充 |
| `707e0a0` | `docs/implementation/implementation-order.md` | Phase 8 T-01b/T-02/T-03/T-05a を完了済みに移動。T-08 を残タスクとして残置 |

### 影響範囲

- `docs/design/chat-design.md`: §2.2、§2.3、§8、§9 を更新。他節 (§1〜§7、§10〜§14) は変更なし
- `docs/implementation/implementation-order.md`: Phase 8 セクションのみ変更。他 Phase は変更なし

---

## Phase 3 リトライ反映ログ (2026-05-15)

Phase 3R レビュー (`3_doc.opus.md` / `3_doc.codex.md`) の BLOCKER / MUST 指摘を受けてドキュメントを修正した。

### 対応内容

#### MUST-D1 / §12・§13 パス名修正 (完了)

実ファイル名と齟齬のあったパスを修正した。

- `sse_handler.go` → `chat_stream_handler.go`
- `chat_understanding/service.go` → `usecase/chat/service.go` (LLM 実行) + `usecase/chat/executor.go` (ジョブ実行 entry)
- Worker 行の記述を "wiring / signal handling / goroutine 起動" に改訂
- §13 を「実装前ステップリスト」から「完了サマリー (主要実装ポイント付き)」に書き換え

コミット: `decffef` (`docs/design/chat-design.md`)

#### MUST-D2 / §9.9 手動テスト手順追記 (完了)

T-08 Playwright が対象外となったため、インテグレーション検証を手動手順で代替した (0_acceptance §3 要件への対応)。

- §9.9 を §9.8 の直後に新規追加
- ローカル起動手順、chat_reply / code_request+codegen / リロード再接続 / 失敗ケースの 5 セクションを記載
- DevTools EventStream での確認ステップを含む

コミット: `c0449c1` (`docs/design/chat-design.md`)

#### MUST-M1 / §9.3 `codegen_enqueue_failed` 経路差異の明記 (完了)

Codex MUST-M1 指摘: recheck 経路と live 経路で emit する event が異なる非対称実装を文書化した。

- 送信者列を "SSE handler (recheck) / chat executor (live)" に変更
- `codegen_started` を "M1b 時点では未実装" と注記追加
- blockquote で経路差異を詳述

その後、executor.go L265-296 の実装を直接確認し「調整中」記述を修正: live 経路は M1b リトライ後も `done{phase:"chat_done", codegen_error:"..."}` を emit する asymmetry が残っているため、「M1b 時点の最終状態」として記述し「調整中」を削除した。

コミット: `9cb6408` (`docs/design/chat-design.md`) + Phase 3 リトライでの追加修正

#### BLOCKER-D1 / BLOCKER-B1 / §9.3 phase キー仕様 (部分対応)

`chat_understanding_done` Meta イベントには metadata の `phase` キーが存在しない実装について調査した。at-implementer の `3_impl.md` および `chat_stream_handler.go` の実装 (recheck 経路) を確認したが、live 経路 (`executor.go`) での Meta event の実際の metadata 構造は executor.go L265-276 の範囲では確認できなかった。

chat-design.md §9.3 の「`metadata.phase` は唯一の手がかり」という記述は recheck 経路向けの説明であり、Meta イベントについては frontend が hardcode している可能性があることを補足として未解決課題に残す。

**未解決**: `chat_understanding_done` Meta event の metadata 構造の正確な仕様は将来タスクで再確認を要する。

#### BLOCKER-B2 / §9.7 feature flag 削除 (対応見送り)

Codex BLOCKER-B2 指摘: `NEXT_PUBLIC_SSE_ENABLED=false` 時の fallback が broken であるとして §9.7 記述の削除を求めた。

しかし at-tester コミット `ad60d48` で「削除された」と記載があるにもかかわらず、`frontend/src/features/editor/domains/workspace/services/chat-api.ts` の grep 結果では `NEXT_PUBLIC_SSE_ENABLED` (L92-93) と `streamChatMessagePollingFallback` (L338) が引き続き存在する。

**コードの実態を信頼し、コミットメッセージに反して §9.7 の削除は見送った**。現状は「fallback 経路は実装上存在するが broken である」という状態であり、§9.7 の記述はそのまま維持する。この discrepancy は main Claude への引き継ぎ事項とする。

#### MUST-M3 / T-02 8ケース表 (完了)

`implementation-order.md` T-02 エントリに、`3_test.md` T-02-c1〜c8 のナンバリングに対応した 8 ケース表を追加した。

コミット: `fd8c2cf` (`docs/implementation/implementation-order.md`)

### 未解決事項・引き継ぎ (Phase 3 リトライ時点)

1. **`chat_understanding_done` Meta event の `phase` キー** → Phase 3R 2 周目で解消済み (下記参照)
2. **`NEXT_PUBLIC_SSE_ENABLED` / `streamChatMessagePollingFallback` の扱い** → Phase 3R 2 周目で解消済み (下記参照)
3. **`codegen_enqueue_failed` asymmetry**: live 経路を recheck 経路に統一する改修は M1b では未実施。将来タスクで対応すること。(残存)

---

## Phase 3R 2 周目反映ログ (2026-05-15)

Phase 3R 2 周目レビュー (`3_doc.opus.v2.md` BLOCKER-V1/V2 + MUST-V1〜V3 / `3_doc.codex.v2.md` MUST-N1〜N4) の指摘を受けてドキュメントを修正した。

### 解消した指摘

#### BLOCKER-V1 / MUST-N1: §9.3 prose と表の自己矛盾解消

Phase 3 リトライ時点で「部分対応」として残置していた §9.3 prose の「`chat_understanding_done` meta は phase キーを含まない」という記述を削除した。実装 (`7817cff`) が meta event に `phase: "chat_understanding_done"` を明示付与しており、表の記述と prose が矛盾していた。

prose を「`done` / `meta` / `failed` のいずれも `metadata.phase` を含む」と書き換えた。

コミット: `1d4e823` (`docs/design/chat-design.md`)

#### BLOCKER-V2 / MUST-N2: §9.7 SSE 必須化への書き換え

Phase 3 リトライ時点で「対応見送り」として残置していた §9.7 の feature flag 記述を全面書き換えた。`ea66ad8` で `streamChatMessagePollingFallback` および `NEXT_PUBLIC_SSE_ENABLED` がフロントエンドから完全削除されており、§9.7 の記述は削除済みコードを前提とする虚偽記述だった。

「SSE 必須化 (M1b)」として節全体を置換した。

コミット: `a7ec95a` (`docs/design/chat-design.md`)

#### MUST-N3: §8 に live 経路の codegen_enqueue_failed wire 例を追記

§8 のパターン 5 を 5a (recheck 経路) と 5b (live 経路) に分割し、live 経路の `done{phase:"chat_done", codegen_error:"..."}` wire 例を追記した。§9.3 blockquote との相互参照も明記した。

コミット: `f3062c1` (`docs/design/chat-design.md`)

#### MUST-V2 / MUST-V3: implementation-order.md の古い記述を最新化

- L90 の「`NEXT_PUBLIC_SSE_ENABLED=false` で fallback」を「削除済み (`ea66ad8`)、SSE 必須化」に書き換え (MUST-V2)
- H-R3 チェックボックスを `[x]` に変更し、858 行縮退後の現状と M1b/M1c 抽出コミット一覧を記載 (MUST-V3)

コミット: `52044e9` (`docs/implementation/implementation-order.md` + `docs/design/chat-design.md` §2.2 NICE-V1 も同コミットで対応)

#### NICE-V1: §2.2 の内部用語 `(BLOCKER-N1 解消)` を外部読者向け表現に置換

「(BLOCKER-N1 解消)」→「(CompleteJob/FailJob 成功後に publish)」に変換した。

#### MUST-N4: chat-sse.spec.ts の skip コメントを M1c deferred 文脈に更新

コメント: 別コミット `chore(e2e)` で対応 (下記)

### コミット一覧

| SHA | ファイル | 対応指摘 |
|---|---|---|
| `1d4e823` | `docs/design/chat-design.md` | BLOCKER-V1 / MUST-N1 |
| `a7ec95a` | `docs/design/chat-design.md` | BLOCKER-V2 / MUST-N2 |
| `f3062c1` | `docs/design/chat-design.md` | MUST-N3 |
| `52044e9` | `docs/implementation/implementation-order.md` + `docs/design/chat-design.md` | MUST-V2 / MUST-V3 / NICE-V1 |
| `911097c` | `docs/plans/.../3_doc.md` | MUST-V1 |
| `0d6c9f0` | `frontend/e2e/chat-sse.spec.ts` | MUST-N4 |

### 残存 NICE と理由

| ID | 内容 | 判断 |
|---|---|---|
| NICE-V2 (Opus) | §9.3 表 `codegen_started` 行の「送信者」列を `codegen executor (TBD)` に変更 | 「M1b 時点では未実装」注記が既に存在し読者への情報として十分。実装前に送信者を確定すると誤誘導になる可能性があるため据え置き |
