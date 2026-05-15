# テスト計画と結果 — M1b: SSE 切替完成 + chat executor 抽出

作成日: 2026-05-15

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
| `consumeResult` | `func(ctx, repo, queue, inflight, chatPubSub, jType, log)` |
| `publishCodegenLifecycleToChat` | `func(ctx, repo, chatPubSub, msg, phase, errCode, errMsg, log)` |
| `Executor.Execute` | `func(ctx, msg *infraredis.JobMessage)` |
| `NewExecutor` | 7 interface 引数 + `*Service` + `workerLogger` |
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
| T-01b-s1 | AC-2 | unit | `Service.RunStream` — onDelta が各 chunk で呼ばれる | red |
| T-01b-s2 | AC-2 | unit | `Service.RunStream` — 成功時に Result を返す | red |
| T-01b-s3 | AC-2 | unit | `Service.RunStream` — LLM エラー時にエラーを返す | red |
| T-01b-s4 | AC-2 | unit | `Service.RunStream` — onDelta=nil でパニックしない | red |
| T-01b-c1 | AC-2 | unit | `consumeResult`: codegen done + AssistantMessageID あり → ChatStream に publish | red |
| T-01b-c2 | AC-2 | unit | `consumeResult`: codegen done + AssistantMessageID なし → publish スキップ | red |
| T-01b-c3 | AC-2 | unit | `consumeResult`: codegen done → CompleteJob 後に publish (順序検証 BLOCKER-N1) | red |
| T-01b-c4 | AC-2 | unit | `consumeResult`: codegen done + CompleteJob 失敗 → publish しない | red |
| T-01b-c5 | AC-2 | unit | `consumeResult`: codegen failed → ChatStream に failed publish | red |
| T-01b-c6 | AC-2 | unit | `consumeResult`: chat job (non-codegen) → publish しない | red |
| T-01b-p1 | AC-2 | unit | `publishCodegenLifecycleToChat`: GetJob 失敗 → warn ログ + 処理継続 | red |
| T-01b-p2 | AC-2 | unit | `publishCodegenLifecycleToChat`: Unmarshal 失敗 → warn ログ + 処理継続 | red |
| T-05a-e1 | AC-1 | unit | `Executor.Execute`: chat_reply → Done{phase:chat_done} publish | red |
| T-05a-e2 | AC-1 | unit | `Executor.Execute`: needs_clarification → Done{phase:chat_done} publish | red |
| T-05a-e3 | AC-1 | unit | `Executor.Execute`: LLM 失敗 → handleChatAttemptFailure 呼び出し | red |
| T-05a-e4 | AC-1 | unit | `Executor.Execute`: 永続化失敗 → handleChatAttemptFailure 呼び出し | red |
| T-05a-e5 | AC-1 | unit | `Executor.Execute`: code_request + enqueue 成功 → Meta publish、Done は publish しない (v3 invariant) | red |
| T-05a-e6 | AC-1 | unit | `Executor.Execute`: chat_reply → Done に phase フィールドあり | red |
| T-05a-e7 | AC-1 | unit | `Executor.Execute`: code_request → AssistantMessageID を codegen JobInput にセット | red |
| T-05a-e8 | AC-1 | unit | `Executor.Execute`: code_request + enqueue 失敗 → Done{codegen_error} publish (v4) | red |
| T-05a-e9 | AC-1 | unit | `Executor.Execute`: code_request + marshal 失敗 → Done{codegen_error} publish (v4) | red |
| T-03-v1 | AC-4 | unit | `streamChatMessage`: done{phase:chat_done} → onDone 呼び + EventSource close | red |
| T-03-v2 | AC-4 | unit | `streamChatMessage`: done{phase:codegen_done} → onDone 呼び + fetchCodegenResult 呼び出し | red |
| T-03-v3 | AC-4 | unit | `streamChatMessage`: done{codegen_error あり} → fetchCodegenResult を呼ばない (BLOCKER-N2) | red |
| T-03-v4 | AC-4 | unit | `streamChatMessage`: failed イベント → onFailed 呼び + EventSource close | red |
| T-03-v5 | AC-4 | unit | `NEXT_PUBLIC_SSE_ENABLED=false` → polling fallback 経路を通る | red |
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

### T-01b (backend worker) — Red (at-implementer 実装待ち)

```
$ cd backend && go vet ./cmd/worker/... 2>&1 | head -5
# cmd/worker: consume_result_test.go:124:3: too many arguments in call to consumeResult
```

`consumeResult` / `publishCodegenLifecycleToChat` の interface 化完了後に Green となる。

### T-05a (backend usecase/chat) — Red (at-implementer 実装待ち)

```
$ cd backend && go vet ./internal/usecase/chat/... 2>&1 | head -3
# internal/usecase/chat: executor_test.go:151:10: undefined: MessageRepository
# internal/usecase/chat: service_test.go:76:16: svc.RunStream undefined
```

`executor.go` / `types.go` の作成 + `Service.RunStream` 実装後に Green となる。

### T-03 (frontend Vitest) — Red (at-implementer 実装待ち)

`streamChatMessage` / `ChatDonePayload` 等が `chat-api.ts` に未定義のため TypeScript エラー。
at-implementer の T-03 実装完了後に Green となる。

### T-08 (frontend E2E Playwright) — skip (at-implementer 実装待ち)

全シナリオに `test.skip(true)` を設定。at-implementer の T-03/T-08 実装完了後に有効化。

## カバレッジ

（実装完了後に記載）

---

## 補足

### seam blocker (T-01b)

`3_contract.md` L207-209 / L221-224 では `consumeResult` / `publishCodegenLifecycleToChat` の引数に `*infraredis.ChatPubSub` (concrete) / `*postgres.JobRepository` (concrete) が指定されているが、testcontainers 禁止のためスタブ注入不可。

テストは以下の interface シグネチャを前提として Red で先行実装する:

```go
// consumeResult の chatPubSub 引数
type chatEventPublisher interface {
    Publish(ctx context.Context, messageID string, event infraredis.ChatEvent) error
}

// publishCodegenLifecycleToChat の repo 引数
type jobGetter interface {
    GetJob(ctx context.Context, id string) (job.Job, error)
}
```

既存の `recordingChatEventPublisher` と `stubJobMaxAttemptsGetter` がそれぞれ上記 interface を実装しており、パターンとして確立済み。
at-implementer が concrete 型で実装した場合、テストがコンパイルエラーとなるため、interface 化を促すシグナルとして機能する。

### 呼び出し順序検証 (BLOCKER-N1 invariant)

`CompleteJob` 成功後のみ publish することを seq 番号パターンで検証。`time.Sleep` 禁止。

```go
type orderedStub struct{ seq []string }
func (s *orderedStub) CompleteJob(...) { s.seq = append(s.seq, "complete") }
func (s *orderedStub) Publish(...) { s.seq = append(s.seq, "publish") }
// assert: seq == ["complete", "publish"]
```

### T-05a の workerLogger

`internal/usecase/chat/executor.go` 内の `workerLogger` は package-local interface と想定。
テストは `slog.Logger` を `io.Discard` にルーティングしたものを使用する (既存パターン踏襲)。

### T-03 / T-08 の実装タイミング

T-03 (Vitest) と T-08 (Playwright E2E) は at-implementer の T-03 / T-08 実装完了後に Green 確認。
現時点では test ファイル skeleton のみ作成し、Red 状態を記録する。
