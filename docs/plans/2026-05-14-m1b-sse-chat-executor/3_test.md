# テスト計画と結果 — M1b: SSE 切替完成 + chat executor 抽出

作成日: 2026-05-15
更新日: 2026-05-15 (Phase 3R リトライ反映)

---

## 着手宣言

### 確定コントラクト (3_contract.md より)

| コンポーネント | シグネチャ / 型 |
| --- | --- |
| `chatMessageReader` | `GetByID(ctx, id, userID string) (chat.Message, error)` |
| `chatStreamSubscriber` | `Subscribe(ctx, messageID string) (*infraredis.ChatSubscription, error)` |
| `chatContentReader` | `Get(ctx, key string) (miniostore.ChatPayload, error)` |
| `extractCodegenJobID` | `func(metadata json.RawMessage) string` |
| `extractCodegenError` | `func(metadata json.RawMessage) string` |
| `emitCodegenDone` | `func(w http.ResponseWriter, flusher http.Flusher, codegenJobID string)` |
| `emitCodegenFailed` | `func(w http.ResponseWriter, flusher http.Flusher, codegenJobID string, j job.Job)` |
| `emitCodegenEnqueueFailed` | `func(w http.ResponseWriter, flusher http.Flusher, codegenErr string)` |
| `sseInitialFlushTimeout` | `const = 10 * time.Minute` (MUST-5) |
| `Service.RunStream` | `func(ctx, req llm.ChatRequest, onDelta func(string)) (*Result, error)` |
| `consumeResult` | `func(ctx, completer, getter, queue, inflight, publisher, jType, log)` |
| `publishCodegenLifecycleToChat` | `func(ctx, getter, publisher, msg, phase, errCode, errMsg, log)` |
| `Executor.Execute` | `func(ctx, msg *infraredis.JobMessage)` |
| `NewExecutor` | 8 interface 引数 + `*Service` + `workerLogger` |
| `streamChatMessage` (TS) | `func(assistantMessageId, handlers) { abort: () => void }` |

### 着手順

1. `3_test.md` テスト一覧作成 (本ファイル)
2. **T-02** helper 単体 → const 値 → chunk/meta → 8ケース recheck → MUST-4/fall-through
3. **T-01b** consumeResult publish + RunStream + publishCodegenLifecycleToChat
4. **T-05a** executor_test.go 新規
5. **T-03** Vitest SSE クライアントモック
6. **T-08** Playwright E2E 3シナリオ

### フレイキー対策

- `time.Sleep` 禁止: backend.md 規約に従い一切使用しない
- `testcontainers` / 実 Redis 禁止: stub-based (channel 注入)
- context deadline ベース: handler のタイムアウトテストは `context.WithDeadline` 相当の const 値確認のみ
- `ChatSubscription` スタブ: `&infraredis.ChatSubscription{Events: ch}` で作成
- recheck「継続」ケース: テスト用 ch を即 close → handler ループが return するのを確認

---

## テスト一覧

| ID | 受入条件 | レイヤー | 概要 | 状態 |
| --- | --- | --- | --- | --- |
| T-02-h1 | AC-3 | unit | `extractCodegenJobID` — metadata にフィールドあり | green |
| T-02-h2 | AC-3 | unit | `extractCodegenJobID` — フィールドなし / 空文字 | green |
| T-02-h3 | AC-3 | unit | `extractCodegenJobID` — malformed JSON → 空文字 | green |
| T-02-h4 | AC-3 | unit | `extractCodegenError` — metadata にフィールドあり | green |
| T-02-h5 | AC-3 | unit | `extractCodegenError` — フィールドなし / 空文字 | green |
| T-02-h6 | AC-3 | unit | `emitCodegenDone` — SSE done イベントに phase:codegen_done + codegen_job_id | green |
| T-02-h7 | AC-3 | unit | `emitCodegenFailed` — SSE failed イベントに phase:codegen_failed + codegen_job_id | green |
| T-02-h8 | AC-3 | unit | `emitCodegenEnqueueFailed` — SSE failed イベントに phase:codegen_enqueue_failed (BLOCKER-N2) | green |
| T-02-d | AC-3 | unit | `sseInitialFlushTimeout == 10 * time.Minute` (MUST-5) | green |
| T-02-b1 | AC-3 | integration | `chunk` イベントを受信しても SSE ループを終了しない | green |
| T-02-b2 | AC-3 | integration | `meta` イベントを受信しても SSE ループを終了しない | green |
| T-02-c1 | AC-3 | integration | recheck: chat status=pending → subscribe 継続 (ケース1) | green |
| T-02-c2 | AC-3 | integration | recheck: chat completed + codegen_job_id なし → chat_done emit (ケース2) | green |
| T-02-c3a | AC-3 | integration | recheck: chat completed + codegen queued → subscribe 継続 (ケース3a) | green |
| T-02-c3b | AC-3 | integration | recheck: chat completed + codegen running → subscribe 継続 (ケース3b) | green |
| T-02-c3c | AC-3 | integration | recheck: chat completed + codegen uploading → subscribe 継続 (ケース3c / MUST-1) | green |
| T-02-c3d | AC-3 | integration | recheck: chat completed + codegen cancel_requested → subscribe 継続 (ケース3d / MUST-1) | green |
| T-02-c4 | AC-3 | integration | recheck: chat completed + codegen done → codegen_done emit (ケース4) | green |
| T-02-c5a | AC-3 | integration | recheck: chat completed + codegen failed → codegen_failed emit (ケース5a) | green |
| T-02-c5b | AC-3 | integration | recheck: chat completed + codegen dlq → codegen_failed emit (ケース5b) | green |
| T-02-c5c | AC-3 | integration | recheck: chat completed + codegen cancelled → codegen_failed emit (ケース5c) | green |
| T-02-c6 | AC-3 | integration | recheck: chat failed → chat_failed emit (ケース6) | green |
| T-02-c7 | AC-3 | integration | recheck: chat completed + codegen_job_id="" + codegen_error="" → chat_done emit (ケース7) | green |
| T-02-c8 | AC-3 | integration | recheck: chat completed + codegen_error != "" → codegen_enqueue_failed emit (ケース8 / BLOCKER-N2) | green |
| T-02-m4 | AC-3 | integration | recheck: GetJob が non-codegen type → subscribe 継続 (MUST-4) | green |
| T-02-ft | AC-3 | integration | fall-through: Meta イベント → Done イベント の順で受信 → SSE に両方流れて終端 | green |
| T-01b-s1 | AC-2 | unit | `Service.RunStream` — onDelta が各 chunk で呼ばれる | green |
| T-01b-s2 | AC-2 | unit | `Service.RunStream` — 成功時に Result を返す | green |
| T-01b-s3 | AC-2 | unit | `Service.RunStream` — LLM エラー時にエラーを返す | green |
| T-01b-s4 | AC-2 | unit | `Service.RunStream` — onDelta=nil でパニックしない | green |
| T-01b-c1 | AC-2 | unit | `consumeResult`: codegen done + AssistantMessageID あり → ChatStream に publish + phase/codegen_job_id 検証 | green |
| T-01b-c2 | AC-2 | unit | `consumeResult`: codegen done + AssistantMessageID なし → publish スキップ | green |
| T-01b-c3 | AC-2 | unit | `consumeResult`: codegen done → CompleteJob 後に publish (順序検証 BLOCKER-N1) | green |
| T-01b-c4 | AC-2 | unit | `consumeResult`: codegen done + CompleteJob 失敗 → publish しない | green |
| T-01b-c5 | AC-2 | unit | `consumeResult`: codegen failed → ChatStream に failed publish + phase 検証 | green |
| T-01b-c6 | AC-2 | unit | `consumeResult`: chat job (non-codegen) → publish しない | green |
| T-01b-p1 | AC-2 | unit | `publishCodegenLifecycleToChat`: GetJob 失敗 → warn ログ + 処理継続 | green |
| T-01b-p2 | AC-2 | unit | `publishCodegenLifecycleToChat`: Unmarshal 失敗 → warn ログ + 処理継続 | green |
| T-05a-e1 | AC-1 | unit | `Executor.Execute`: chat_reply → Done{phase:chat_done} publish | green |
| T-05a-e2 | AC-1 | unit | `Executor.Execute`: needs_clarification → Done{phase:chat_done} publish | green |
| T-05a-e3 | AC-1 | unit | `Executor.Execute`: LLM 失敗 + 最終 attempt → handleChatAttemptFailure 呼び出し | green |
| T-05a-e3b | AC-1 | unit | `Executor.Execute`: LLM 失敗 + 非最終 attempt → Failed event publish なし / PushResult あり (MUST-T2) | green |
| T-05a-e4 | AC-1 | unit | `Executor.Execute`: 永続化失敗 → handleChatAttemptFailure 呼び出し | green |
| T-05a-e5 | AC-1 | unit | `Executor.Execute`: code_request + enqueue 成功 → Meta publish、Done は publish しない (v3 invariant) | green |
| T-05a-e6 | AC-1 | unit | `Executor.Execute`: chat_reply → Done に phase フィールドあり | green |
| T-05a-e7 | AC-1 | unit | `Executor.Execute`: code_request → AssistantMessageID を codegen JobInput にセット | green |
| T-05a-e8 | AC-1 | unit | `Executor.Execute`: code_request + enqueue 失敗 → Done{codegen_error} publish (v4) | green |
| T-05a-e9 | AC-1 | unit | `Executor.Execute`: code_request + marshal 失敗 → enqueuer 非呼出し + Done{codegen_error} publish (v4 / BLOCKER-T1) | green |
| T-03-v1 | AC-4 | unit | `streamChatMessage`: done{phase:chat_done} → onDone 呼び + EventSource close | green |
| T-03-v2 | AC-4 | unit | `streamChatMessage`: done{phase:codegen_done} → onDone 呼び + fetchCodegenResult 呼び出し | green |
| T-03-v3 | AC-4 | unit | `streamChatMessage`: done{codegen_error あり} → fetchCodegenResult を呼ばない (BLOCKER-N2) | green |
| T-03-v4 | AC-4 | unit | `streamChatMessage`: failed イベント → onFailed 呼び + EventSource close | green |
| T-03-v5 | AC-4 | unit | `NEXT_PUBLIC_SSE_ENABLED=false` → polling fallback (削除: fallback 実装が at-implementer リトライで除去されたため / BLOCKER-T2) | 削除 |
| T-03-meta | AC-4 | unit | `streamChatMessage`: meta イベント → onMeta 呼び + EventSource 継続 | green |
| T-08-e1 | AC-5 | e2e | chat_reply 完了シナリオ: POST → SSE done → UI 確認 | skip (skeleton) |
| T-08-e2 | AC-5 | e2e | code_request → codegen 完了: SSE meta → done → fetchCodegenResult → UI 確認 | skip (skeleton) |
| T-08-e3 | AC-5 | e2e | streaming 中リロード → 再接続 → done 受信確認 | skip (skeleton) |

---

## 実行サマリ

### T-02 (backend api) — Green 確認済み (2026-05-15)

```
$ cd backend && go test ./internal/app/api/... -count=1
ok  github.com/T4ko0522/VODAI/backend/internal/app/api  1.915s
```

対象テスト (33 件すべて pass):
- TestSseInitialFlushTimeout_IsTenMinutes
- TestExtractCodegenJobID_{Present,MissingField,EmptyString,MalformedJSON,NilMetadata}
- TestExtractCodegenError_{Present,Missing,EmptyString}
- TestEmitCodegenDone_SSEPayload
- TestEmitCodegenFailed_SSEPayload
- TestEmitCodegenEnqueueFailed_SSEPayload
- TestChunkEventContinuesSSELoop
- TestMetaEventContinuesSSELoop
- TestRecheck_{ChatPending,ChatCompletedNoCodegen,ChatCompletedCodegenQueued,ChatCompletedCodegenRunning,ChatCompletedCodegenUploading,ChatCompletedCodegenCancelRequested,ChatCompletedCodegenDone,ChatCompletedCodegenFailed,ChatCompletedCodegenDLQ,ChatCompletedCodegenCancelled,ChatFailed,ChatCompletedButCodegenIDAbsent,ChatCompletedCodegenEnqueueFailed,GetJobReturnsNonCodegenType}_*
- TestStreamFallthrough_ChatMetaThenCodegenDone

### T-01b (backend worker) — Green 確認済み (2026-05-15 Phase 3R リトライ)

```
$ cd backend && go test ./cmd/worker/... -count=1
ok  github.com/T4ko0522/VODAI/backend/cmd/worker  1.294s
```

対象テスト (15 件すべて pass):
- TestConsumeResult_CodegenDone_PublishesToChatStream_WhenAssistantMessageIDPresent
- TestConsumeResult_CodegenDone_SkipsPublish_WhenAssistantMessageIDEmpty
- TestConsumeResult_CodegenDone_PublishOrderIsAfterCompleteJob
- TestConsumeResult_CodegenDone_SkipsPublish_WhenCompleteJobFails
- TestConsumeResult_CodegenFailed_PublishesFailedToChatStream
- TestConsumeResult_NonCodegenJob_SkipsPublish
- TestPublishCodegenLifecycleToChat_GetJobFails_LogsAndContinues
- TestPublishCodegenLifecycleToChat_UnmarshalFails_LogsAndContinues
- TestResolveChatMaxAttempts (サブテスト5件含む)
- TestHandleChatAttemptFailureSurfacesTerminalOnFinalAttempt
- TestHandleChatAttemptFailureSuppressesTerminalOnIntermediateAttempt
- TestHandleChatAttemptFailureSuppressesPublishWhenMarkFailedIsStale
- TestHandleResultPersistFailureRequeuesUnderCap
- TestHandleResultPersistFailureReleasesAtCap
- TestHandleResultPersistFailureFallsBackOnPushError

### T-05a (backend usecase/chat) — Green 確認済み (2026-05-15 Phase 3R リトライ)

```
$ cd backend && go test ./internal/usecase/chat/... -count=1
ok  github.com/T4ko0522/VODAI/backend/internal/usecase/chat  1.451s
```

対象テスト (16 件すべて pass):
- TestRunStream_CallsOnDeltaForEachChunk
- TestRunStream_CallsOnDeltaInOrder
- TestRunStream_ReturnsResultOnSuccess
- TestRunStream_ReturnsErrorOnLLMFailure
- TestRunStream_NilOnDeltaDoesNotPanic
- TestExecutor_Execute_ChatReplyPublishesDoneWithPhaseChatDone
- TestExecutor_Execute_NeedsClarificationPublishesDoneWithPhaseChatDone
- TestExecutor_Execute_LLMFailureCallsHandleChatAttemptFailure
- TestExecutor_Execute_ChatFailureOnNonFinalAttempt_DoesNotPublishFailed (新規 MUST-T2)
- TestExecutor_Execute_PersistFailureCallsHandleChatAttemptFailure
- TestExecutor_Execute_CodeRequestSuccessPublishesMetaNotDone
- TestExecutor_Execute_ChatReplyPublishesDoneWithPhase
- TestExecutor_Execute_PassesAssistantMessageIDToCodegenInput
- TestExecutor_Execute_PassesAssistantMessageIDToCodegenInput_Detailed
- TestExecutor_Execute_CodeRequestEnqueueFailurePublishesDoneWithCodegenError
- TestExecutor_Execute_CodeRequestMarshalFailurePublishesDoneWithCodegenError (実テスト化 BLOCKER-T1)

### T-03 (frontend Vitest) — Green 確認済み (2026-05-15 Phase 3R リトライ)

```
$ cd frontend && pnpm vitest run src/features/editor/domains/workspace/services/__tests__/chat-api-sse.test.ts
  5 tests passed
```

```
$ cd frontend && pnpm vitest run src/features/editor/domains/layout/hooks/__tests__/use-editor-ui-state.test.ts
  11 tests passed
```

T-03-v5 は at-implementer リトライで polling fallback が削除されたため、テスト自体を削除 (BLOCKER-T2)。

### T-08 (frontend E2E Playwright) — skip (skeleton 維持)

全シナリオに `test.skip(true)` を設定。E2E 有効化は M2 以降。

## カバレッジ

```
backend/internal/usecase/chat: 16 tests, 0 failures
backend/cmd/worker:             15 tests, 0 failures
backend/internal/app/api:       33 tests, 0 failures (T-02)
frontend (Vitest):              16 tests, 0 failures (T-03 + use-editor-ui-state)
```

---

## 補足

### seam blocker (T-01b) — 解消済み

`consumeResult` / `publishCodegenLifecycleToChat` の interface 化が at-implementer により完了。
`chatEventPublisher` / `jobGetter` / `jobResultCompleter` / `resultPopper` / `inflightRemover` interface が `main.go` に定義されており、テストから stub 注入が可能になった。

### 呼び出し順序検証 (BLOCKER-N1 invariant)

`CompleteJob` 成功後のみ publish することを seq 番号パターンで検証。`time.Sleep` 禁止。

```go
type orderedStub struct{ seq []string }
func (s *orderedStub) CompleteJob(...) { s.seq = append(s.seq, "complete") }
func (s *orderedStub) Publish(...) { s.seq = append(s.seq, "publish") }
// assert: seq == ["complete", "publish"]
```

### marshalCodegen seam (BLOCKER-T1)

`Executor.marshalCodegen func(any)([]byte,error)` フィールドを追加し、`json.Marshal` 失敗を
テストから注入できる seam を設けた。`NewExecutor` のシグネチャは不変 (既存テストへの影響なし)。
production 経路はデフォルト `json.Marshal` のまま。

### T-03-v5 削除 (BLOCKER-T2)

`NEXT_PUBLIC_SSE_ENABLED` feature flag と `streamChatMessagePollingFallback` が
at-implementer リトライで除去されたため、テスト自体を削除した。
fallback 経路そのものが存在しないため、テストの存在意義がない。

### T-08 セレクタ実在性チェック (NICE-N2 フォロー)

T-08 有効化 (test.skip 解除) 前に以下のコマンドでセレクタ実在性を確認すること:

```sh
grep -r "data-testid=\"chat-input\"" frontend/src/
grep -r "data-testid=\"assistant-message-pending\"" frontend/src/
grep -r "data-testid=\"assistant-message-completed\"" frontend/src/
grep -r "data-testid=\"codegen-completed\"" frontend/src/
```

### Phase 3 リトライ (2026-05-15)

Phase 3R レビュー (test Opus / Codex) の指摘を受けて以下を修正:

| 修正 | 内容 | コミット |
| --- | --- | --- |
| BLOCKER-T1 | T-05a-e9 実テスト化 (marshalCodegen seam + enqueuer 非呼出し + Done{codegen_error} assert) | 0caf61a |
| BLOCKER-T2 | T-03-v5 削除 (fallback 実装除去に伴い) | ad60d48 |
| MUST-T1 | T-01b-c1/c5 に metadata.phase/codegen_job_id 検証追加 | 86ca7fc |
| MUST-T2 | T-05a-e3b 新規追加 (non-final attempt で Failed event 非 publish を pin) | 1a0a9de |
| MUST-T3 | 本ファイル (3_test.md) 状態列を green に更新 | 本コミット |
