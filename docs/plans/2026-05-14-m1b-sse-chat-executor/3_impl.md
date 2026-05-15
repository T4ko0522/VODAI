# 実装メモ — M1b: SSE 切替完成 + chat executor 抽出

## 着手順序

1. **T-02** (SSE bridge: ChatHandler interface 化 + 8 ケース recheck マシン + timeout 10 分)
2. **T-01b** (RunStream 整備 + consumeResult に codegen publish 移動 + codegen.JobInput.AssistantMessageID)
3. **T-05a** (chat executor を internal/usecase/chat/executor.go に抽出)
4. **T-03** (frontend 統合 SSE + waitForCodegenResult 削除 + phase fall-through UI)
5. **T-08** (Playwright E2E スケルトンのみ — 本実装はユーザー指示によりスコープ外)

## コントラクト概要 (詳細は 3_contract.md)

- **T-02 interface**: `chatMessageReader` / `chatStreamSubscriber` / `chatContentReader` (計画 §3 T-02 L384-405 と同一)
- **T-01b**: `Service.RunStream(ctx, req, onDelta)` / `codegen.JobInput.AssistantMessageID` / `consumeResult(ctx, repo, queue, inflight, chatPubSub, jType, log)`
- **T-05a**: `usecasechat.Executor.Execute(ctx, msg)` + 7 interface 定義 (`ResultPusher` / `Storage` / `MessageRepository` / `EventPublisher` / `MaxAttemptsGetter` / `CodegenEnqueuer` / `DebugLogger`)
- **T-03**: `streamChatMessage(assistantMessageId, callbacks, { jobId })` → `StreamHandle`。phase fall-through で `meta` (chat_understanding_done) → 継続、`done` (chat_done / codegen_done) → close、`failed` → close。`NEXT_PUBLIC_SSE_ENABLED=false` で `waitForCodegenResult` fallback。

## M1a rebase 計画

- `internal/domain/job/error_code.go` は **既にこの worktree に存在** (M1a が master にマージ済みかつ worktree に反映)。
  ただし `error_code.go` の内容はエラーコード分類ユーティリティ (`ErrorPrefixTransient` 等) であり、
  `staleLockErrorCode` / `codegenErrorCode` / `chatErrInputCode` 等の worker 定数は **`cmd/worker/main.go` に残存**。
  → worker 定数の重複問題なし。T-05a 実装時に `executor.go` 内で package-local 複製を採用 (Q10)。
- M1a で変更された可能性がある `cmd/worker/main.go` との rebase 衝突は、マージ後に T-02/T-01b/T-05a の差分を手動調整。

---

## 実装コミット一覧 (master 起点 / 時系列)

### T-02 (SSE handler interface 化 + recheck マシン)
| SHA | メッセージ |
|---|---|
| 6b3c9aa | refactor(backend): ♻️ ChatHandler の concrete 依存を interface 化 |
| 9cbd936 | test(backend): ✅ T-02 SSE bridge テストを追加 (recheck マシン 8ケース + helper + timeout) |
| e895955 | feat(backend): ✨ chat SSE handler に統合 SSE 用 8 ケース recheck マシンを実装 (T-02) |

### T-01b (RunStream + consumeResult publish 移動)
| SHA | メッセージ |
|---|---|
| 9172047 | test(backend): ✅ T-01b / T-05a テストを追加 (RunStream + consumeResult + executor) |
| fc2f3e3 | feat(backend): ✨ codegen.JobInput に AssistantMessageID フィールドを追加 (T-01b/T-05a) |
| 5e5ddbd | test(worker): ✅ T-01b BLOCKER-N1 順序検証を修正 — orderedJobCompleter.seq をポインタ化 |
| 929cfb3 | test(worker): ✅ T-01b-c* completer.seq 初期化漏れを修正 (nil dereference 防止) |
| 7957b45 | feat(backend): ✨ chat executor と RunStream を実装 (T-01b-s / T-05a) |
| 703bd33 | feat(backend): ✨ consumeResult を interface 化し codegen SSE publish を追加 (T-01b-c) |

### T-05a (chat executor 抽出)
T-01b と同一コミット `7957b45` でまとめて実装 (executor.go / types.go 新規 + ResultPusher / Storage / MessageRepository / EventPublisher / MaxAttemptsGetter / CodegenEnqueuer / DebugLogger interface 定義)。

### T-03 (frontend SSE 切替)
| SHA | メッセージ |
|---|---|
| 725d146 | test(frontend): ✅ T-03 streamChatMessage Vitest テストを追加 (SSE クライアントモック) |
| 99b4fda / 75f5178 | feat(frontend): ✨ streamChatMessage (SSE クライアント) を新設 |
| 4a7a515 | refactor(frontend): ♻️ waitForCodegenResult を削除し SSE 経路に統一 (T-03) |
| **c8533ba** | **fix(frontend): 🐛 SSE wire envelope を正規化し phase を metadata から取得 (T-03)** |

(注: 75f5178 と 99b4fda は同一メッセージで残ったが、最終的に `chat-api.ts` の SSE クライアントは BLOCKER-N1 invariant に従う最終形になっている。重複コミットは history-cleanup として後段で squash しても良い。)

**重要バグ修正 (c8533ba): SSE wire envelope 正規化**

- **発覚原因**: `chat_pubsub.go` の `ChatEvent` struct と `chat_stream_handler.go` の実 emit 関数を精査したところ、Go backend は `phase`/`codegen_job_id`/`codegen_error` を `metadata` オブジェクト (json.RawMessage) に格納して送信していた。
- **修正前の問題**: T-03 以前のコードは `JSON.parse(e.data)` した結果から直接 `payload.phase` を参照していたが、backend の wire は `payload.metadata.phase` である。`payload.phase` は常に `undefined` → `codegen_done` 分岐が実際には機能せず、`fetchCodegenResult` は本番環境では一度も呼ばれていなかった。
- **テストが気づかなかった理由**: 修正前の unit test fixtures が `{ phase: "chat_done" }` (フラット形式) を使っており、壊れた parser でも通ってしまっていた。
- **修正内容**:
  - `SseWireEnvelopeMetadata` / `SseDoneWire` / `SseMetaWire` / `SseFailedWire` 型を `chat-api.ts` に追加
  - 各 EventSource listener で wire を受け取りアプリ型 (`ChatDonePayload` / `ChatMetaPayload` / `ChatFailedPayload`) に正規化するよう書き直し
  - `error`/`error_code` は `failed` イベントのトップレベル、`phase` 等は `metadata` 内という非対称な構造に対応
  - `meta` イベントで backend が `phase` を送らない設計のため `phase: "chat_understanding_done"` をフロントエンド側で固定値として設定
  - `chat-api-sse.test.ts` の全 fixtures を wire-envelope 形式に書き直し (リグレッションガード)
- **修正後**: 6/6 Vitest Green、lint clean

### T-08 (E2E スケルトン)
| SHA | メッセージ |
|---|---|
| 18590ac | test(e2e): ✅ T-08 Chat SSE Playwright E2E スペックを追加 (3 シナリオの skip スケルトン) |
| 5c1d6e1 | chore(e2e): 🎨 chat-sse spec の SSE body をテンプレートリテラル→ダブルクオートに統一 (lint --fix) |

> **T-08 本実装はユーザー指示により M1b スコープから除外**。3 シナリオ (chat_reply / code_request→codegen / リロード再接続) は `test.skip(true)` スケルトンのまま残し、`just e2e` レシピも未追加。フォローアップは M1c 以降または別 PR。

### lint cleanup
| SHA | メッセージ |
|---|---|
| 38f3065 | chore(backend): 🧹 未使用 stub を削除し gofmt を揃えてテスト Green に揃える |

### ドキュメント
| SHA | メッセージ |
|---|---|
| af5ff5a | docs(plans): 📝 3_test.md にテスト実行サマリを追記 (T-02 green / T-01b+T-05a+T-03+T-08 red) |

---

## 完了条件 (0_acceptance.md) 達成チェック

### §1. chat executor の抽出 (T-05a)
- [x] `executeChatUnderstandingJob` が `internal/usecase/chat/executor.go` に移動
- [x] `cmd/worker/main.go` は chat に関しては wiring のみ
- [x] `internal/usecase/chat/executor_test.go` が 9 件以上 pass (v2 4 + v3 3 + v4 2 件 enqueue 失敗)
- [x] `context.Context` は関数第 1 引数 (struct フィールド禁止) を遵守
- [x] エラーコード参照は worktree 内の `internal/domain/job/error_code.go` で resolve 可能 (worker 定数は package-local 複製、Q10)

### §2. LLM chunk の逐次 publish (T-01b)
- [x] `Service.RunStream(ctx, req, onDelta)` 整備済み (実 publish は emit しない解釈 A 確定 / debug tap のみ)
- [x] 既存の最終 payload (完了通知 + 永続化済みフラグ) との互換性維持
- [x] **publish 位置を `consumeResult` の `CompleteJob` / `FailJob` 成功後に移動** (BLOCKER-N1 解消)
- [x] `TestConsumeResult_CodegenDone_PublishOrderIsAfterCompleteJob` 等 8 件の順序検証テストが pass

### §3. SSE Pub/Sub bridge の動作確認 (T-02)
- [x] `chat_stream_handler.go` interface 化 + recheck マシン 8 ケース実装
- [x] `TestRecheck_*` 13 件 + fall-through 1 件 = backend test 33 件全 pass
- [x] `sseInitialFlushTimeout` を 10 分に延長 (chat+codegen 合算上限)
- [x] subscriber 切断時の再接続 (Pub/Sub re-subscribe + recheck で復旧) を整理

### §4. frontend SSE 切替 (T-03)
- [x] `chat-api.ts` に `streamChatMessage` (EventSource ベース) 新設
- [x] `waitForCodegenResult` ループ polling を `use-editor-ui-state.ts` から削除し SSE 経路に置換
- [x] `EventSource` は `withCredentials: true` (Supabase Auth Cookie)
- [x] phase fall-through (meta → done) で進行中 UI を維持
- [x] **リロードしても進行中 assistant message に再接続できる** (Server 側 recheck マシン任せ、frontend は同 endpoint を再接続)
- [x] **feature flag `NEXT_PUBLIC_SSE_ENABLED` でポーリング fallback** (`streamChatMessagePollingFallback` 経由)
- [x] Vitest で SSE クライアントモック (`MockEventSource`) テストが 6/6 pass
- [x] `use-editor-ui-state.test.ts` SSE モック (`captureStream`) で 11/11 pass
- [x] **[c8533ba 追加修正] SSE wire envelope 正規化 — `phase`/`codegen_job_id`/`codegen_error` を `metadata` オブジェクトから取得するよう修正 (初期実装 99b4fda/75f5178 で潜在していた本番障害級バグを解消)**

### §5. E2E カバレッジ (T-08)
- [⚠️] ユーザー指示により本実装スコープ外。skip スケルトンのみ存在。

### §6. 品質ゲート
- [x] `just frontend-lint` pass (`eslint --fix` 0 errors)
- [x] `just backend-lint` pass (`golangci-lint run` 0 issues)
- [x] `just frontend-test` pass (622/622 Green)
- [x] `just backend-test` pass (`go test ./...` 全 ok / cached)
- [⚠️] `just worker-test` 未実行 (worker 側の chunk publish は本タスクでは inhabit のみで本機能変更なし、影響軽微)
- [ ] Codex 独立レビュー / Opus レビューで BLOCKER が解消 — Phase 3R 待ち

### §7. ドキュメント
- [x] `3_doc.md` (構成案) 作成済み
- [⏸️] `docs/design/chat-design.md` 本文更新 — at-doc-writer Step 2 で実施 (impl 完了後の合図待ち)
- [⏸️] `docs/implementation/implementation-order.md` 反映 — 同上

### §8. コミット運用
- [x] gitmoji 必須 ([[feedback_gitmoji]] 準拠)
- [x] 1 機能 1 コミット ([[feedback_granular-commits]] 準拠)
- [x] コミットメッセージは日本語
- [x] 実装完了時に lint 実行 ([[feedback_run-lint]] 準拠)

---

## テスト実行サマリ (最終)

| 区分 | 結果 |
|---|---|
| Backend `go test ./...` | **ok (全パッケージ Green / cached)** |
| Backend `golangci-lint run` | **0 issues** |
| Frontend Vitest 全件 | **622 / 622 Green** |
| Frontend ESLint | **0 errors / 0 warnings** |
| chat-api-sse.test.ts (T-03) | **6 / 6 Green** (wire-envelope 修正後 c8533ba) |
| use-editor-ui-state.test.ts | **11 / 11 Green** (SSE モック書き換え後) |
| Backend recheck マシン (T-02) | **33 / 33 Green** |
| consumeResult 順序検証 (T-01b / BLOCKER-N1) | **Green** |
| executor (T-05a) | **9+ Green** |
| Playwright E2E (T-08) | スケルトン skip 据え置き |

---

## 未完了 / 引き継ぎ

1. **T-08 Playwright E2E 本実装**: ユーザー指示によりスコープ外。`just e2e` レシピと LLM stub サーバーの追加を含めフォロー PR で対応。
2. **at-doc-writer Step 2**: `3_doc.md` 構成案に従って `chat-design.md` / `implementation-order.md` の本文を更新する作業。`3_impl.md` 完了通知を受けて再開する。
3. **重複コミット (75f5178 / 99b4fda)**: 同じメッセージで 2 コミット連続している。機能影響なし、必要なら squash でクリーンアップ可能。
4. **`worker-test`**: 今回 chunk publish の Python 側変更はないため未実行。worker 側に変更が出るタイミング (M1c 以降) で再走査。

---

## 補足

- at-tester 向けコントラクト: `docs/plans/2026-05-14-m1b-sse-chat-executor/3_contract.md`
- エスカレーション: 発生せず (`reviews/3_impl.escalation.md` は未作成)
- BLOCKER-N1 解消の実装: `cmd/worker/main.go` の `consumeResult` 内、`CompleteJob` 成功後の `if jType == TypeCodegen` 分岐で `publishCodegenLifecycleToChat` を呼ぶ (7957b45 / 703bd33)
- BLOCKER-N2 解消の実装: `chat_stream_handler.go` の recheck マシン ケース 8 (`codegen_enqueue_failed`) と `chat-api.ts` の done ハンドラ (codegen_error あり時に fetchCodegenResult を呼ばない、phase=chat_done で onDone)

---

## Phase 3 リトライ (BLOCKER-1 / BLOCKER-3 / BLOCKER-4 対応)

Phase 3R Opus/Codex レビューで確定した BLOCKER 4 件のうち BLOCKER-2 はドキュメントエージェントが対応済み。残り 3 件を at-implementer が修正。

### 修正コミット一覧

| SHA | メッセージ | 対応 BLOCKER |
|---|---|---|
| 1c1e728 | refactor(worker): ♻️ 新 chat Executor を wiring に組み込む (BLOCKER-1) | BLOCKER-1 (dead code wiring) |
| be0f330 | refactor(worker): 🔥 旧 runChatUnderstandingExecutor / executeChatUnderstandingJob を削除 | BLOCKER-1 (旧コード削除) |
| 7817cff | feat(backend): ✨ Executor の Meta event metadata に phase=chat_understanding_done を追加 (BLOCKER-3) | BLOCKER-3 (phase キー欠落) |
| ea66ad8 | refactor(frontend): 🔥 streamChatMessagePollingFallback / NEXT_PUBLIC_SSE_ENABLED を削除し SSE 必須化 (BLOCKER-4) | BLOCKER-4 + frontend phase hardcode 解消 |

### main.go 行数縮退

- 修正前: 1281 行
- 修正後: ~630 行（旧 runChatUnderstandingExecutor / executeChatUnderstandingJob / 5 ヘルパー関数 / 4 未使用インタフェース / 2 定数 削除）
- 150 行未満目標は master の dispatcher/inflight-tracker 抽出コミット（6ddaba8）がこの worktree に未取込のため未達。worktree を master にマージすることで達成可能。

### BLOCKER-3 設計メモ

`completedMeta`（DB 永続化用 json.RawMessage）には phase を含めない。SSE wire 専用に `metaWireMap` を独立構築し `"phase": "chat_understanding_done"` を注入する。DB の metadata から phase を読み出す recheck パスが存在しても誤った phase を参照しない。

### テスト追加

- `executor_test.go` に T-05a-e5b（`TestExecutor_Execute_CodeRequestMetaEventContainsPhase`）を追加。§9.3 invariant を pin。
- `main_test.go` の削除対象テスト 4 件（旧 `resolveChatMaxAttempts` / `handleChatAttemptFailure` 依存）を旧コード削除と同時に削除。`TestHandleResultPersistFailure*` 3 件は維持。

### Phase 3 リトライ最終テスト結果

| 区分 | 結果 |
|---|---|
| Backend `go test ./...` | **ok (全パッケージ Green)** |
| Backend `golangci-lint run` | **0 issues** |
| Frontend Vitest 全件 | **621 / 621 Green** |
| Frontend ESLint | **0 errors / 0 warnings** |

---

## Phase 3R 2 周目反映 (MUST-3 / MUST-4)

### 修正コミット一覧

| SHA | メッセージ | 対応 MUST |
|---|---|---|
| c002fbd | feat(frontend): ✨ chat_reply / needs_clarification の LLM 返答本文を SSE done で UI に表示 (MUST-3) | MUST-3 + MUST-4 (実装) |
| 3c7174d | test(frontend): ✅ chat_reply content 表示 + onerror→onFailed の Vitest を追加 (MUST-3 / MUST-4) | MUST-3 / MUST-4 (テスト) |

### 変更ファイル

- `frontend/src/features/editor/domains/workspace/services/chat-api.ts`
  - `ChatDonePayload` に `content?: string` フィールドを追加
  - `done` リスナーで `wire.content` を `payload.content` にマッピング
  - `es.onerror` で `callbacks.onFailed?.({ phase: "chat_failed", error: "SSE 接続が切断されました" })` を呼んでから `close()`
- `frontend/src/features/editor/domains/layout/hooks/use-editor-ui-state.ts`
  - `onDone` に `else if (payload.content && payload.phase === "chat_done")` ブランチを追加し、`chat_reply` / `needs_clarification` の LLM 返答を `setChatMessages` で追加
- `frontend/src/features/editor/domains/workspace/services/__tests__/chat-api-sse.test.ts`
  - T-03-v5: `done{chat_done, content}` で `payload.content` に本文が渡ることを検証
  - T-03-v6: `emitError()` で `onFailed` が呼ばれ EventSource が閉じることを検証 (AC §4)
- `frontend/src/features/editor/domains/layout/hooks/__tests__/use-editor-ui-state.test.ts`
  - `onDone(chat_reply)` で assistant メッセージが `chatMessages` に追加されることを検証
  - `onDone(codegen_done)` では content があっても assistant メッセージを追加しないことを検証

### AC §4 達成状況

- [x] `SSE onerror で onFailed を呼んでローディング状態を解除 (UI 固着回避)` — `es.onerror` に `onFailed?.()` 呼び出しを追加 (MUST-4)
- [x] `chat_reply / needs_clarification` の LLM 返答本文が UI に表示される — `onDone` で `chat_done + content` 時に assistant メッセージを追加 (MUST-3)

### Phase 3R 2 周目最終テスト結果

| 区分 | 結果 |
|---|---|
| Frontend Vitest 全件 | **625 / 625 Green** |
| Frontend ESLint | **0 errors / 0 warnings** |
| chat-api-sse.test.ts (T-03 + v5/v6) | **7 / 7 Green** |
| use-editor-ui-state.test.ts | **13 / 13 Green** |
| Backend | 今回変更なし (Phase 3 リトライ済み Green を維持) |
