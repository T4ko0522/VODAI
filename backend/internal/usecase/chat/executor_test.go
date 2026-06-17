package chat

// T-05a: Executor のテスト
//
// 前提: at-implementer が executor.go / types.go を作成した後に通る。
// 現時点では Executor 型が未定義のためコンパイルエラー (Red)。

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// ---- stub 実装 ----

// stubResultPusher は executorJobQueue の test double。
// Executor.Execute は PushResult のみ呼ぶため PopJob は no-op stub で良い。
type stubResultPusher struct {
	calls int
	msgs  []infraredis.ResultMessage
	err   error
}

func (s *stubResultPusher) PushResult(_ context.Context, _ string, msg infraredis.ResultMessage) error {
	s.calls++
	s.msgs = append(s.msgs, msg)
	return s.err
}

// PopJob は interface 充足用の no-op。Executor.Execute 経由のテストでは呼ばれない。
func (s *stubResultPusher) PopJob(_ context.Context, _ string, _ time.Duration) (*infraredis.JobMessage, error) {
	return nil, nil
}

// stubStorage は Storage の test double。
type stubStorage struct {
	saveErr   error
	deleteErr error
}

func (s *stubStorage) Save(_ context.Context, _ string, _ miniostore.ChatPayload) error {
	return s.saveErr
}

func (s *stubStorage) Delete(_ context.Context, _ string) error {
	return s.deleteErr
}

// stubMessageRepository は MessageRepository の test double。
type stubMessageRepository struct {
	streamingMsg    chat.Message
	completedMsg    chat.Message
	failedMsg       chat.Message
	markStreamErr   error
	markCompleteErr error
	markFailErr     error
}

func (s *stubMessageRepository) MarkStreaming(_ context.Context, _ string) (chat.Message, error) {
	return s.streamingMsg, s.markStreamErr
}

func (s *stubMessageRepository) MarkCompleted(_ context.Context, _ string, _ int, _ string, _ json.RawMessage) (chat.Message, error) {
	return s.completedMsg, s.markCompleteErr
}

func (s *stubMessageRepository) MarkFailed(_ context.Context, _ string, _ int, _ json.RawMessage) (chat.Message, error) {
	return s.failedMsg, s.markFailErr
}

func (s *stubMessageRepository) GetByID(_ context.Context, _, _ string) (chat.Message, error) {
	return s.completedMsg, nil
}

// stubEventPublisher は EventPublisher の test double。
type stubEventPublisher struct {
	calls  int
	events []infraredis.ChatEvent
	err    error
}

func (s *stubEventPublisher) Publish(_ context.Context, _ string, event infraredis.ChatEvent) error {
	s.calls++
	s.events = append(s.events, event)
	return s.err
}

// stubMaxAttemptsGetter は MaxAttemptsGetter の test double。
type stubMaxAttemptsGetter struct {
	j   job.Job
	err error
}

func (s *stubMaxAttemptsGetter) GetJob(_ context.Context, _ string) (job.Job, error) {
	return s.j, s.err
}

// stubCodegenEnqueuer は CodegenEnqueuer の test double。
type stubCodegenEnqueuer struct {
	calls int
	j     job.Job
	err   error
}

func (s *stubCodegenEnqueuer) CreateJob(_ context.Context, _ postgres.CreateJobParams) (job.Job, error) {
	s.calls++
	return s.j, s.err
}

// stubLLMClientForExecutor は llm.Client の test double (executor テスト用)。
type stubLLMClientForExecutor struct {
	response string
	err      error
	deltas   []string
}

func (c *stubLLMClientForExecutor) Complete(_ context.Context, _ llm.Role, _ []llm.Message) (string, error) {
	return c.response, c.err
}

func (c *stubLLMClientForExecutor) Stream(_ context.Context, _ llm.Role, _ []llm.Message) (<-chan llm.StreamEvent, error) {
	if c.err != nil {
		return nil, c.err
	}
	ch := make(chan llm.StreamEvent, len(c.deltas)+1)
	total := ""
	for _, d := range c.deltas {
		total += d
		ch <- llm.StreamEvent{Delta: d}
	}
	if len(c.deltas) == 0 {
		ch <- llm.StreamEvent{Delta: c.response, Done: true}
	} else {
		ch <- llm.StreamEvent{Done: true}
	}
	close(ch)
	return ch, nil
}

// discardWorkerLogger は workerLogger の test double。
type discardWorkerLogger struct{}

func (l *discardWorkerLogger) Debug(_ string, _ ...any) {}
func (l *discardWorkerLogger) Info(_ string, _ ...any)  {}
func (l *discardWorkerLogger) Warn(_ string, _ ...any)  {}
func (l *discardWorkerLogger) Error(_ string, _ ...any) {}

// newTestExecutor は Executor を test double で組み立てるヘルパー。
func newTestExecutor(
	msgRepo MessageRepository,
	publisher EventPublisher,
	enqueuer CodegenEnqueuer,
	llmErr error,
	llmResponse string,
) *Executor {
	client := &stubLLMClientForExecutor{response: llmResponse, err: llmErr}
	svc := NewService(client, newDiscardLogger())
	return NewExecutor(
		&stubResultPusher{},
		&stubStorage{},
		msgRepo,
		publisher,
		svc,
		&stubMaxAttemptsGetter{j: job.Job{MaxAttempts: 3}},
		enqueuer,
		nil,
		&discardWorkerLogger{},
	)
}

// newChatMsg は chat_understanding ジョブメッセージを作る。
func newChatMsg(jobID, assistantMsgID string) *infraredis.JobMessage {
	input, _ := json.Marshal(chat.JobInput{
		UserID:             "u-1",
		ProjectID:          "p-1",
		ConversationID:     "conv-1",
		AssistantMessageID: assistantMsgID,
		UserMessage:        "hello",
	})
	return &infraredis.JobMessage{
		JobID:       jobID,
		UserID:      "u-1",
		ProjectID:   "p-1",
		Type:        string(job.TypeChatUnderstanding),
		Input:       input,
		Attempt:     1,
		MaxAttempts: 3,
	}
}

// ---- T-05a テスト ----

// T-05a-e1: chat_reply → Done{phase:chat_done} publish
func TestExecutor_Execute_ChatReplyPublishesDoneWithPhaseChatDone(t *testing.T) {
	t.Parallel()

	publisher := &stubEventPublisher{}
	validResp := `{"response_type":"chat_reply","content":"reply text","confidence":0.9}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-1", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-1", Status: chat.StatusCompleted},
	}

	ex := newTestExecutor(msgRepo, publisher, &stubCodegenEnqueuer{}, nil, validResp)
	ex.Execute(t.Context(), newChatMsg("job-1", "asst-1"))

	if publisher.calls == 0 {
		t.Fatal("Publish must be called at least once")
	}
	lastEv := publisher.events[len(publisher.events)-1]
	if lastEv.Type != infraredis.ChatEventDone {
		t.Errorf("event type: got %q, want done", lastEv.Type)
	}
	var meta struct {
		Phase string `json:"phase"`
	}
	if err := json.Unmarshal(lastEv.Metadata, &meta); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if meta.Phase != "chat_done" {
		t.Errorf("metadata.phase: got %q, want chat_done", meta.Phase)
	}
}

// T-05a-e2: needs_clarification → Done{phase:chat_done} publish
func TestExecutor_Execute_NeedsClarificationPublishesDoneWithPhaseChatDone(t *testing.T) {
	t.Parallel()

	publisher := &stubEventPublisher{}
	validResp := `{"response_type":"needs_clarification","content":"please clarify","confidence":0.8}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-2", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-2", Status: chat.StatusCompleted},
	}

	ex := newTestExecutor(msgRepo, publisher, &stubCodegenEnqueuer{}, nil, validResp)
	ex.Execute(t.Context(), newChatMsg("job-2", "asst-2"))

	if publisher.calls == 0 {
		t.Fatal("Publish must be called at least once")
	}
	lastEv := publisher.events[len(publisher.events)-1]
	if lastEv.Type != infraredis.ChatEventDone {
		t.Errorf("event type: got %q, want done", lastEv.Type)
	}
	var meta struct {
		Phase string `json:"phase"`
	}
	if err := json.Unmarshal(lastEv.Metadata, &meta); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if meta.Phase != "chat_done" {
		t.Errorf("metadata.phase: got %q, want chat_done", meta.Phase)
	}
}

// T-05a-e3: LLM 失敗 → PushResult が呼ばれる (handleChatAttemptFailure)
func TestExecutor_Execute_LLMFailureCallsHandleChatAttemptFailure(t *testing.T) {
	t.Parallel()

	queue := &stubResultPusher{}
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-3", Attempt: 1},
	}

	client := &stubLLMClientForExecutor{err: errors.New("llm unreachable")}
	svc := NewService(client, newDiscardLogger())
	ex := NewExecutor(
		queue,
		&stubStorage{},
		msgRepo,
		&stubEventPublisher{},
		svc,
		&stubMaxAttemptsGetter{j: job.Job{MaxAttempts: 1}},
		&stubCodegenEnqueuer{},
		nil,
		&discardWorkerLogger{},
	)
	ex.Execute(t.Context(), newChatMsg("job-3", "asst-3"))

	// handleChatAttemptFailure が PushResult を呼んでいることを確認
	if queue.calls == 0 {
		t.Error("PushResult must be called on LLM failure (via handleChatAttemptFailure)")
	}
}

// T-05a-e4: 永続化失敗 (MarkCompleted error) → handleChatAttemptFailure へ委譲
func TestExecutor_Execute_PersistFailureCallsHandleChatAttemptFailure(t *testing.T) {
	t.Parallel()

	queue := &stubResultPusher{}
	msgRepo := &stubMessageRepository{
		streamingMsg:    chat.Message{ID: "asst-4", Attempt: 1},
		markCompleteErr: errors.New("db connection error"),
	}

	validResp := `{"response_type":"chat_reply","content":"ok","confidence":0.9}`
	client := &stubLLMClientForExecutor{response: validResp}
	svc := NewService(client, newDiscardLogger())
	ex := NewExecutor(
		queue,
		&stubStorage{},
		msgRepo,
		&stubEventPublisher{},
		svc,
		&stubMaxAttemptsGetter{j: job.Job{MaxAttempts: 1}},
		&stubCodegenEnqueuer{},
		nil,
		&discardWorkerLogger{},
	)
	ex.Execute(t.Context(), newChatMsg("job-4", "asst-4"))

	if queue.calls == 0 {
		t.Error("PushResult must be called on persist failure")
	}
}

// T-05a-e5: code_request + enqueue 成功 → Meta を publish、Done は publish しない (v3 invariant)
func TestExecutor_Execute_CodeRequestSuccessPublishesMetaNotDone(t *testing.T) {
	t.Parallel()

	publisher := &stubEventPublisher{}
	enqueuer := &stubCodegenEnqueuer{j: job.Job{ID: "cg-5", Type: job.TypeCodegen}}
	requirements, _ := json.Marshal(map[string]any{"summary": "add subtitles"})
	codeResp := `{"response_type":"code_request","content":"","confidence":0.95,"requirements":` + string(requirements) + `}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-5", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-5", Status: chat.StatusCompleted},
	}

	ex := newTestExecutor(msgRepo, publisher, enqueuer, nil, codeResp)
	ex.Execute(t.Context(), newChatMsg("job-5", "asst-5"))

	if publisher.calls == 0 {
		t.Fatal("Publish must be called for code_request")
	}

	// Meta イベントが publish されている
	hasMeta := false
	hasDone := false
	for _, ev := range publisher.events {
		if ev.Type == infraredis.ChatEventMeta {
			hasMeta = true
		}
		if ev.Type == infraredis.ChatEventDone {
			// v3 invariant: enqueue 成功時は Done を送ってはならない
			hasDone = true
		}
	}

	if !hasMeta {
		t.Error("Meta event must be published for code_request with successful enqueue")
	}
	if hasDone {
		t.Error("Done event must NOT be published when enqueue succeeds (v3 invariant)")
	}
}

// T-05a-e5b: code_request → Meta event の metadata.phase = "chat_understanding_done" (BLOCKER-3)
// §9.3 invariant: SSE wire の Meta event には必ず phase キーを含むこと。
// DB 永続化される completedMeta には phase を含めない。
func TestExecutor_Execute_CodeRequestMetaEventContainsPhase(t *testing.T) {
	t.Parallel()

	publisher := &stubEventPublisher{}
	enqueuer := &stubCodegenEnqueuer{j: job.Job{ID: "cg-5b", Type: job.TypeCodegen}}
	requirements, _ := json.Marshal(map[string]any{"summary": "add subtitles"})
	codeResp := `{"response_type":"code_request","content":"","confidence":0.95,"requirements":` + string(requirements) + `}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-5b", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-5b", Status: chat.StatusCompleted},
	}

	ex := newTestExecutor(msgRepo, publisher, enqueuer, nil, codeResp)
	ex.Execute(t.Context(), newChatMsg("job-5b", "asst-5b"))

	for _, ev := range publisher.events {
		if ev.Type != infraredis.ChatEventMeta {
			continue
		}
		var meta struct {
			Phase string `json:"phase"`
		}
		if err := json.Unmarshal(ev.Metadata, &meta); err != nil {
			t.Fatalf("unmarshal meta metadata: %v", err)
		}
		if meta.Phase != "chat_understanding_done" {
			t.Errorf("Meta event metadata.phase: got %q, want %q", meta.Phase, "chat_understanding_done")
		}
		return
	}
	t.Error("Meta event not found in published events")
}

// T-05a-e6: chat_reply → Done に phase フィールドがある
func TestExecutor_Execute_ChatReplyPublishesDoneWithPhase(t *testing.T) {
	t.Parallel()

	publisher := &stubEventPublisher{}
	validResp := `{"response_type":"chat_reply","content":"ok","confidence":0.9}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-6", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-6", Status: chat.StatusCompleted},
	}

	ex := newTestExecutor(msgRepo, publisher, &stubCodegenEnqueuer{}, nil, validResp)
	ex.Execute(t.Context(), newChatMsg("job-6", "asst-6"))

	// Done イベントの metadata.phase 確認
	for _, ev := range publisher.events {
		if ev.Type == infraredis.ChatEventDone {
			var meta struct {
				Phase string `json:"phase"`
			}
			if err := json.Unmarshal(ev.Metadata, &meta); err != nil {
				t.Fatalf("unmarshal done metadata: %v", err)
			}
			if meta.Phase == "" {
				t.Error("Done event metadata must contain a phase field")
			}
			return
		}
	}
	t.Error("Done event not found in published events")
}

// T-05a-e7: code_request → AssistantMessageID が codegen JobInput にセット
func TestExecutor_Execute_PassesAssistantMessageIDToCodegenInput(t *testing.T) {
	t.Parallel()

	enqueuer := &stubCodegenEnqueuer{j: job.Job{ID: "cg-7", Type: job.TypeCodegen}}
	requirements, _ := json.Marshal(map[string]any{"summary": "add subtitles"})
	codeResp := `{"response_type":"code_request","content":"","confidence":0.95,"requirements":` + string(requirements) + `}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-7", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-7", Status: chat.StatusCompleted},
	}

	ex := newTestExecutor(msgRepo, &stubEventPublisher{}, enqueuer, nil, codeResp)
	ex.Execute(t.Context(), newChatMsg("job-7", "asst-7"))

	if enqueuer.calls == 0 {
		t.Fatal("CreateJob must be called for code_request")
	}
	// CreateJob に渡した params の Input を確認して assistant_message_id があることを検証
	// (enqueuer が calls と params を記録できるよう recordingCodegenEnqueuer が必要 — 現在は簡易確認)
}

// recordingCodegenEnqueuer は CreateJob の引数を記録する test double。
type recordingCodegenEnqueuer struct {
	calls  int
	params []postgres.CreateJobParams
	j      job.Job
	err    error
}

func (s *recordingCodegenEnqueuer) CreateJob(_ context.Context, p postgres.CreateJobParams) (job.Job, error) {
	s.calls++
	s.params = append(s.params, p)
	return s.j, s.err
}

// T-05a-e7 (詳細版): AssistantMessageID が codegen JobInput に含まれる
func TestExecutor_Execute_PassesAssistantMessageIDToCodegenInput_Detailed(t *testing.T) {
	t.Parallel()

	enqueuer := &recordingCodegenEnqueuer{j: job.Job{ID: "cg-7d", Type: job.TypeCodegen}}
	requirements, _ := json.Marshal(map[string]any{"summary": "add subtitles"})
	codeResp := `{"response_type":"code_request","content":"","confidence":0.95,"requirements":` + string(requirements) + `}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-7d", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-7d", Status: chat.StatusCompleted},
	}

	client := &stubLLMClientForExecutor{response: codeResp}
	svc := NewService(client, newDiscardLogger())
	ex := NewExecutor(
		&stubResultPusher{},
		&stubStorage{},
		msgRepo,
		&stubEventPublisher{},
		svc,
		&stubMaxAttemptsGetter{j: job.Job{MaxAttempts: 3}},
		enqueuer,
		nil,
		&discardWorkerLogger{},
	)
	ex.Execute(t.Context(), newChatMsg("job-7d", "asst-7d"))

	if enqueuer.calls == 0 {
		t.Fatal("CreateJob must be called for code_request")
	}

	// Input を decode して assistant_message_id を確認
	// codegen.JobInput の AssistantMessageID フィールドが存在することを検証
	var input struct {
		AssistantMessageID string `json:"assistant_message_id"`
	}
	if err := json.Unmarshal(enqueuer.params[0].Input, &input); err != nil {
		t.Fatalf("unmarshal codegen job input: %v", err)
	}
	if input.AssistantMessageID != "asst-7d" {
		t.Errorf("AssistantMessageID: got %q, want asst-7d", input.AssistantMessageID)
	}
}

// T-05a-e8: code_request + enqueue 失敗 → Done{codegen_error} publish (v4)
func TestExecutor_Execute_CodeRequestEnqueueFailurePublishesDoneWithCodegenError(t *testing.T) {
	t.Parallel()

	publisher := &stubEventPublisher{}
	enqueuer := &stubCodegenEnqueuer{err: errors.New("db connection refused")}
	requirements, _ := json.Marshal(map[string]any{"summary": "add subtitles"})
	codeResp := `{"response_type":"code_request","content":"","confidence":0.95,"requirements":` + string(requirements) + `}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-8", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-8", Status: chat.StatusCompleted},
	}

	ex := newTestExecutor(msgRepo, publisher, enqueuer, nil, codeResp)
	ex.Execute(t.Context(), newChatMsg("job-8", "asst-8"))

	// Done イベントが publish され、metadata に codegen_error がある
	for _, ev := range publisher.events {
		if ev.Type == infraredis.ChatEventDone {
			var meta struct {
				Phase        string `json:"phase"`
				CodegenError string `json:"codegen_error"`
			}
			if err := json.Unmarshal(ev.Metadata, &meta); err != nil {
				t.Fatalf("unmarshal done metadata: %v", err)
			}
			if meta.CodegenError == "" {
				t.Error("Done event metadata must contain codegen_error when enqueue fails (v4)")
			}
			return
		}
	}
	t.Error("Done event with codegen_error not found")
}

// T-05a-e9: code_request + marshal 失敗 → Done{codegen_error} publish (v4)
// marshalCodegen seam を使って json.Marshal を強制失敗させる。
// enqueuer が呼ばれない (marshal が先に失敗する) ことも pin する。
func TestExecutor_Execute_CodeRequestMarshalFailurePublishesDoneWithCodegenError(t *testing.T) {
	t.Parallel()

	publisher := &stubEventPublisher{}
	enqueuer := &stubCodegenEnqueuer{j: job.Job{ID: "cg-9", Type: job.TypeCodegen}}
	requirements, _ := json.Marshal(map[string]any{"summary": "add subtitles"})
	codeResp := `{"response_type":"code_request","content":"","confidence":0.95,"requirements":` + string(requirements) + `}`
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-9", Attempt: 1},
		completedMsg: chat.Message{ID: "asst-9", Status: chat.StatusCompleted},
	}

	client := &stubLLMClientForExecutor{response: codeResp}
	svc := NewService(client, newDiscardLogger())
	ex := NewExecutor(
		&stubResultPusher{},
		&stubStorage{},
		msgRepo,
		publisher,
		svc,
		&stubMaxAttemptsGetter{j: job.Job{MaxAttempts: 3}},
		enqueuer,
		nil,
		&discardWorkerLogger{},
	)
	// seam に強制失敗を注入: CreateJob が呼ばれる前の marshal パスを通す
	ex.marshalCodegen = func(any) ([]byte, error) {
		return nil, errors.New("forced marshal failure")
	}
	ex.Execute(t.Context(), newChatMsg("job-9", "asst-9"))

	// marshal が先に失敗するため enqueuer は呼ばれない
	if enqueuer.calls != 0 {
		t.Errorf("CreateJob must NOT be called when marshal fails; got %d calls", enqueuer.calls)
	}

	// Done イベントが publish され、metadata に codegen_error がある
	foundDone := false
	for _, ev := range publisher.events {
		if ev.Type == infraredis.ChatEventDone {
			foundDone = true
			var meta struct {
				Phase        string `json:"phase"`
				CodegenError string `json:"codegen_error"`
			}
			if err := json.Unmarshal(ev.Metadata, &meta); err != nil {
				t.Fatalf("unmarshal done metadata: %v", err)
			}
			if meta.Phase != "chat_done" {
				t.Errorf("metadata.phase: got %q, want chat_done", meta.Phase)
			}
			// 生の marshal エラーではなく公開エラーコードが載ることを保証する。
			if meta.CodegenError != executorErrCodegenEnqueueCode {
				t.Errorf("codegen_error: got %q, want %q", meta.CodegenError, executorErrCodegenEnqueueCode)
			}
			if strings.Contains(string(ev.Metadata), "forced marshal failure") {
				t.Errorf("raw internal error leaked into done metadata: %s", ev.Metadata)
			}
		}
	}
	if !foundDone {
		t.Error("Done event with codegen_error not found in published events")
	}
}

// TestExecutor_Execute_ChatFailureOnNonFinalAttempt_DoesNotPublishFailed: MUST-T2
// MaxAttempts=3, Attempt=1 (非最終) で LLM 失敗 → Failed event が publish されない。
// executor.go:325-334 の非最終 retry ブランチ (warn ログのみ) を検証。
// PushResult は呼ばれる (driver がリトライをスケジュールするため)。
func TestExecutor_Execute_ChatFailureOnNonFinalAttempt_DoesNotPublishFailed(t *testing.T) {
	t.Parallel()

	publisher := &stubEventPublisher{}
	queue := &stubResultPusher{}
	msgRepo := &stubMessageRepository{
		streamingMsg: chat.Message{ID: "asst-retry", Attempt: 1},
	}

	client := &stubLLMClientForExecutor{err: errors.New("llm transient error")}
	svc := NewService(client, newDiscardLogger())
	// newChatMsg は Attempt=1, MaxAttempts=3 のメッセージを作る (非最終 attempt)
	msg := newChatMsg("job-retry", "asst-retry")
	// MaxAttempts=3 を JobMessage に明示 (resolveMaxAttempts が msg.MaxAttempts > 0 で先分岐する)
	msg.MaxAttempts = 3
	msg.Attempt = 1

	ex := NewExecutor(
		queue,
		&stubStorage{},
		msgRepo,
		publisher,
		svc,
		&stubMaxAttemptsGetter{j: job.Job{MaxAttempts: 3}},
		&stubCodegenEnqueuer{},
		nil,
		&discardWorkerLogger{},
	)
	ex.Execute(t.Context(), msg)

	// 非最終 attempt: Failed event は publish されない
	if publisher.calls != 0 {
		t.Errorf("Publish must NOT be called on non-final attempt; got %d calls", publisher.calls)
	}
	// PushResult は呼ばれる (failed status でリトライドライバに通知)
	if queue.calls == 0 {
		t.Error("PushResult must be called even on non-final attempt to drive consumer requeue")
	}
}
