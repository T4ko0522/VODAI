package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// ---- T-02-d: sseInitialFlushTimeout の const 値確認 (MUST-5) ----

func TestSseInitialFlushTimeout_IsTenMinutes(t *testing.T) {
	t.Parallel()
	const want = 10 * time.Minute
	if sseInitialFlushTimeout != want {
		t.Fatalf("sseInitialFlushTimeout: got %v, want %v (MUST-5: chat + codegen の合算を許容するため 10 分)", sseInitialFlushTimeout, want)
	}
}

// ---- T-02-h: helper 関数の単体テスト ----

func TestExtractCodegenJobID_Present(t *testing.T) {
	t.Parallel()
	meta := json.RawMessage(`{"codegen_job_id":"abc-123","other":"x"}`)
	got := extractCodegenJobID(meta)
	if got != "abc-123" {
		t.Fatalf("extractCodegenJobID: got %q, want %q", got, "abc-123")
	}
}

func TestExtractCodegenJobID_MissingField(t *testing.T) {
	t.Parallel()
	meta := json.RawMessage(`{"other":"x"}`)
	if got := extractCodegenJobID(meta); got != "" {
		t.Fatalf("extractCodegenJobID with missing field: got %q, want empty", got)
	}
}

func TestExtractCodegenJobID_EmptyString(t *testing.T) {
	t.Parallel()
	meta := json.RawMessage(`{"codegen_job_id":""}`)
	if got := extractCodegenJobID(meta); got != "" {
		t.Fatalf("extractCodegenJobID with empty value: got %q, want empty", got)
	}
}

func TestExtractCodegenJobID_MalformedJSON(t *testing.T) {
	t.Parallel()
	if got := extractCodegenJobID(json.RawMessage(`not json`)); got != "" {
		t.Fatalf("extractCodegenJobID with malformed JSON: got %q, want empty", got)
	}
}

func TestExtractCodegenJobID_NilMetadata(t *testing.T) {
	t.Parallel()
	if got := extractCodegenJobID(nil); got != "" {
		t.Fatalf("extractCodegenJobID with nil: got %q, want empty", got)
	}
}

func TestExtractCodegenError_Present(t *testing.T) {
	t.Parallel()
	meta := json.RawMessage(`{"codegen_error":"enqueue failed: redis down"}`)
	got := extractCodegenError(meta)
	if got != "enqueue failed: redis down" {
		t.Fatalf("extractCodegenError: got %q, want %q", got, "enqueue failed: redis down")
	}
}

func TestExtractCodegenError_Missing(t *testing.T) {
	t.Parallel()
	if got := extractCodegenError(json.RawMessage(`{"other":"x"}`)); got != "" {
		t.Fatalf("extractCodegenError with missing field: got %q, want empty", got)
	}
}

func TestExtractCodegenError_EmptyString(t *testing.T) {
	t.Parallel()
	if got := extractCodegenError(json.RawMessage(`{"codegen_error":""}`)); got != "" {
		t.Fatalf("extractCodegenError with empty value: got %q, want empty", got)
	}
}

func TestEmitCodegenDone_SSEPayload(t *testing.T) {
	t.Parallel()
	rec := httptest.NewRecorder()
	emitCodegenDone(rec, rec, "job-456")

	body := rec.Body.String()
	if !strings.HasPrefix(body, "event: done\n") {
		t.Fatalf("emitCodegenDone: expected done event, got %q", body)
	}
	data := extractSSEData(t, body)
	var ev infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &ev); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if ev.Type != infraredis.ChatEventDone {
		t.Errorf("event type: got %q, want %q", ev.Type, infraredis.ChatEventDone)
	}
	var meta struct {
		Phase        string `json:"phase"`
		CodegenJobID string `json:"codegen_job_id"`
	}
	if err := json.Unmarshal(ev.Metadata, &meta); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if meta.Phase != "codegen_done" {
		t.Errorf("metadata.phase: got %q, want codegen_done", meta.Phase)
	}
	if meta.CodegenJobID != "job-456" {
		t.Errorf("metadata.codegen_job_id: got %q, want job-456", meta.CodegenJobID)
	}
}

func TestEmitCodegenFailed_SSEPayload(t *testing.T) {
	t.Parallel()
	rec := httptest.NewRecorder()
	j := job.Job{
		ID:        "job-789",
		Status:    job.StatusFailed,
		Error:     ptr("codegen llm error"),
		ErrorCode: ptr("ERR_CODEGEN_LLM"),
	}
	emitCodegenFailed(rec, rec, "job-789", j)

	body := rec.Body.String()
	if !strings.HasPrefix(body, "event: failed\n") {
		t.Fatalf("emitCodegenFailed: expected failed event, got %q", body)
	}
	data := extractSSEData(t, body)
	var ev infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &ev); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if ev.Type != infraredis.ChatEventFailed {
		t.Errorf("event type: got %q, want %q", ev.Type, infraredis.ChatEventFailed)
	}
	var meta struct {
		Phase        string `json:"phase"`
		CodegenJobID string `json:"codegen_job_id"`
	}
	if err := json.Unmarshal(ev.Metadata, &meta); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if meta.Phase != "codegen_failed" {
		t.Errorf("metadata.phase: got %q, want codegen_failed", meta.Phase)
	}
	if meta.CodegenJobID != "job-789" {
		t.Errorf("metadata.codegen_job_id: got %q, want job-789", meta.CodegenJobID)
	}
}

func TestEmitCodegenEnqueueFailed_SSEPayload(t *testing.T) {
	t.Parallel()
	rec := httptest.NewRecorder()
	// 引数は executor が metadata に保存する公開エラーコード。生の内部エラーは
	// wire に載せず、error_code と汎用メッセージのみを公開する。
	emitCodegenEnqueueFailed(rec, rec, "ERR_CHAT_CODEGEN_ENQUEUE")

	body := rec.Body.String()
	if !strings.HasPrefix(body, "event: failed\n") {
		t.Fatalf("emitCodegenEnqueueFailed: expected failed event, got %q", body)
	}
	data := extractSSEData(t, body)
	var ev infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &ev); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if ev.Type != infraredis.ChatEventFailed {
		t.Errorf("event type: got %q, want %q", ev.Type, infraredis.ChatEventFailed)
	}
	if ev.ErrorCode != "ERR_CHAT_CODEGEN_ENQUEUE" {
		t.Errorf("event.error_code: got %q, want ERR_CHAT_CODEGEN_ENQUEUE", ev.ErrorCode)
	}
	var meta struct {
		Phase     string `json:"phase"`
		Error     string `json:"error"`
		ErrorCode string `json:"error_code"`
	}
	if err := json.Unmarshal(ev.Metadata, &meta); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if meta.Phase != "codegen_enqueue_failed" {
		t.Errorf("metadata.phase: got %q, want codegen_enqueue_failed", meta.Phase)
	}
	if meta.ErrorCode != "ERR_CHAT_CODEGEN_ENQUEUE" {
		t.Errorf("metadata.error_code: got %q, want ERR_CHAT_CODEGEN_ENQUEUE", meta.ErrorCode)
	}
	// 生の内部エラー文字列が wire に載らないことを保証する。
	if strings.Contains(body, "redis connection refused") {
		t.Errorf("raw internal error leaked into SSE payload: %q", body)
	}
}

// extractSSEData は SSE body から最初の data 行の中身を取り出す。
func extractSSEData(t *testing.T, body string) string {
	t.Helper()
	for _, line := range strings.Split(body, "\n") {
		if strings.HasPrefix(line, "data: ") {
			return strings.TrimPrefix(line, "data: ")
		}
	}
	t.Fatalf("no data line found in SSE body: %q", body)
	return ""
}

// extractLastSSEData は SSE body から最後の data 行の中身を取り出す。
// fall-through テストのように複数イベントがある場合に最後のイベントのデータを取得するために使う。
func extractLastSSEData(t *testing.T, body string) string {
	t.Helper()
	last := ""
	for _, line := range strings.Split(body, "\n") {
		if strings.HasPrefix(line, "data: ") {
			last = strings.TrimPrefix(line, "data: ")
		}
	}
	if last == "" {
		t.Fatalf("no data line found in SSE body: %q", body)
	}
	return last
}

// ptr は string ポインタを返すヘルパー。
func ptr(s string) *string { return &s }

// ---- stub 実装 ----

// stubMessageReader は chatMessageReader の stub 実装。
type stubMessageReader struct {
	initial chat.Message
	recheck chat.Message
	calls   int
}

func (s *stubMessageReader) GetByID(_ context.Context, _, _ string) (chat.Message, error) {
	s.calls++
	if s.calls == 1 {
		return s.initial, nil
	}
	return s.recheck, nil
}

func (s *stubMessageReader) InsertUserMessage(_ context.Context, _, _, _, _ string) (chat.Message, error) {
	return chat.Message{}, nil
}

func (s *stubMessageReader) InsertPendingAssistantMessage(_ context.Context, _, _, _ string) (chat.Message, error) {
	return chat.Message{}, nil
}

func (s *stubMessageReader) MarkFailed(_ context.Context, _ string, _ int, _ json.RawMessage) (chat.Message, error) {
	return chat.Message{}, nil
}

// stubStreamSubscriber は chatStreamSubscriber の stub 実装。
// calls カウンタで Subscribe 呼び出し回数を検証できる (P1 fast-path 用)。
// err が nil でない場合は Subscribe がそれを返す (Redis 一時障害シミュレーション)。
type stubStreamSubscriber struct {
	sub   *infraredis.ChatSubscription
	calls int
	err   error
}

func (s *stubStreamSubscriber) Subscribe(_ context.Context, _ string) (*infraredis.ChatSubscription, error) {
	s.calls++
	if s.err != nil {
		return nil, s.err
	}
	return s.sub, nil
}

// stubContentReader は chatContentReader の stub 実装。
type stubContentReader struct {
	payload miniostore.ChatPayload
}

func (s *stubContentReader) Get(_ context.Context, _ string) (miniostore.ChatPayload, error) {
	return s.payload, nil
}

func (s *stubContentReader) Save(_ context.Context, _ string, _ miniostore.ChatPayload) error {
	return nil
}

func (s *stubContentReader) Delete(_ context.Context, _ string) error {
	return nil
}

// stubJobStore は jobStore の stub 実装 (recheck ケースで使用)。
type stubJobStore struct {
	j   job.Job
	err error
}

func (s *stubJobStore) GetJob(_ context.Context, _ string) (job.Job, error) {
	if s.err != nil {
		return job.Job{}, s.err
	}
	return s.j, nil
}

func (s *stubJobStore) CreateJob(_ context.Context, _ postgres.CreateJobParams) (job.Job, error) {
	return job.Job{}, nil
}

func (s *stubJobStore) CancelJob(_ context.Context, _ string, _ *string) (job.Job, error) {
	return job.Job{}, nil
}

func (s *stubJobStore) RetryJob(_ context.Context, _ string, _ time.Time, _, _ *string, _ *string) (postgres.RetryJobResult, error) {
	return postgres.RetryJobResult{}, nil
}

// newStreamRequest は handleChatMessageStream 用の HTTP リクエストを作る。
func newStreamRequest(t *testing.T, messageID, userID string) *http.Request {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet,
		"/chat/messages/"+messageID+"/stream",
		http.NoBody)
	req.SetPathValue("messageId", messageID)
	ctx := auth.WithUserID(req.Context(), userID)
	return req.WithContext(ctx)
}

// makeStreamRequest は handleChatMessageStream 用の HTTP リクエストを作る (T-02b で使用)。
func makeStreamRequest(t *testing.T, messageID, userID string) *http.Request {
	t.Helper()
	return newStreamRequest(t, messageID, userID)
}

// makeChatHandlerWithStubs はテスト用 ChatHandler を組み立てる。
func makeChatHandlerWithStubs(
	initial, recheck chat.Message,
	events chan infraredis.ChatEvent,
	js *stubJobStore,
) (*ChatHandler, *stubMessageReader) {
	sub := infraredis.NewTestSubscription(events)
	msgReader := &stubMessageReader{initial: initial, recheck: recheck}
	if js == nil {
		js = &stubJobStore{}
	}
	h := &ChatHandler{
		messages: msgReader,
		pubsub:   &stubStreamSubscriber{sub: sub},
		storage:  &stubContentReader{},
		jobs:     js,
		log:      newDiscardLogger(),
	}
	return h, msgReader
}

// runHandler は ChatHandler で handleChatMessageStream を呼んで SSE body を返す。
func runHandler(t *testing.T, h *ChatHandler, messageID, userID string) string {
	t.Helper()
	// newStreamRequest が作った auth context を維持したまま timeout を追加する。
	// .WithContext(ctx) で上書きすると auth.WithUserID の情報が失われるため、
	// auth context を先に確立してから timeout を重ねる。
	baseReq := newStreamRequest(t, messageID, userID)
	ctx, cancel := context.WithTimeout(baseReq.Context(), 5*time.Second)
	defer cancel()
	req := baseReq.WithContext(ctx)
	rec := httptest.NewRecorder()
	h.handleChatMessageStream(rec, req)
	return rec.Body.String()
}

// completedMsgWithMeta は指定 metadata の completed assistant メッセージを返す。
func completedMsgWithMeta(meta map[string]any) chat.Message {
	raw, _ := json.Marshal(meta)
	key := "some/key"
	return chat.Message{
		ID:                "msg-r",
		UserID:            "user-1",
		Role:              chat.RoleAssistant,
		Status:            chat.StatusCompleted,
		ContentStorageKey: &key,
		Metadata:          raw,
	}
}

// ---- T-02-b: chunk / meta イベントは SSE ループを終了しない ----

func TestChunkEventContinuesSSELoop(t *testing.T) {
	t.Parallel()

	pending := chat.Message{
		ID:     "msg-1",
		Role:   chat.RoleAssistant,
		Status: chat.StatusPending,
	}
	events := make(chan infraredis.ChatEvent, 4)
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventChunk, Content: "hello"}
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventDone}
	close(events)

	h, _ := makeChatHandlerWithStubs(pending, pending, events, nil)

	rec := httptest.NewRecorder()
	req := makeStreamRequest(t, "msg-1", "user-1")
	h.handleChatMessageStream(rec, req)

	body := rec.Body.String()
	if !strings.Contains(body, "event: chunk\n") {
		t.Errorf("expected chunk event in SSE body, got %q", body)
	}
	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done event in SSE body, got %q", body)
	}
}

func TestMetaEventContinuesSSELoop(t *testing.T) {
	t.Parallel()

	pending := chat.Message{
		ID:     "msg-2",
		Role:   chat.RoleAssistant,
		Status: chat.StatusPending,
	}
	events := make(chan infraredis.ChatEvent, 4)
	metaMeta, _ := json.Marshal(map[string]any{
		"phase":          "chat_understanding_done",
		"response_type":  "code_request",
		"codegen_job_id": "cg-001",
	})
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventMeta, Metadata: metaMeta}
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventDone}
	close(events)

	h, _ := makeChatHandlerWithStubs(pending, pending, events, nil)

	rec := httptest.NewRecorder()
	req := makeStreamRequest(t, "msg-2", "user-1")
	h.handleChatMessageStream(rec, req)

	body := rec.Body.String()
	if !strings.Contains(body, "event: meta\n") {
		t.Errorf("expected meta event in SSE body, got %q", body)
	}
	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done event in SSE body, got %q", body)
	}
}

// ---- T-02-c: recheck マシン (8 ケース) ----

// ケース 1: chat pending → subscribe 継続
func TestRecheck_ChatPending_SubscribeContinues(t *testing.T) {
	t.Parallel()

	pending := chat.Message{
		ID:     "msg-p",
		UserID: "user-1",
		Role:   chat.RoleAssistant,
		Status: chat.StatusPending,
	}
	events := make(chan infraredis.ChatEvent, 2)
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventDone}
	close(events)

	h, _ := makeChatHandlerWithStubs(pending, pending, events, nil)
	body := runHandler(t, h, "msg-p", "user-1")

	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done event from subscribe, got %q", body)
	}
}

// ケース 2: chat completed, codegen_job_id 無し → 即 chat_done emit
func TestRecheck_ChatCompletedNoCodegen_EmitsChatDone(t *testing.T) {
	t.Parallel()

	msg := completedMsgWithMeta(map[string]any{"phase": "chat_done", "response_type": "chat_reply"})
	events := make(chan infraredis.ChatEvent)
	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{},
		storage:  &stubContentReader{payload: miniostore.ChatPayload{Content: "reply text"}},
		pubsub:   &stubStreamSubscriber{sub: infraredis.NewTestSubscription(events)},
		log:      newDiscardLogger(),
	}

	body := runHandler(t, h, "msg-r", "user-1")
	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done event, got %q", body)
	}
	if strings.Contains(body, "event: failed\n") {
		t.Errorf("unexpected failed event, got %q", body)
	}
}

// ケース 3a: codegen queued → subscribe 継続
func TestRecheck_ChatCompletedCodegenQueued_SubscribeContinues(t *testing.T) {
	t.Parallel()
	testCodegenInProgressRecheck(t, job.StatusQueued)
}

// ケース 3b: codegen running → subscribe 継続
func TestRecheck_ChatCompletedCodegenRunning_SubscribeContinues(t *testing.T) {
	t.Parallel()
	testCodegenInProgressRecheck(t, job.StatusRunning)
}

// ケース 3c: codegen uploading → subscribe 継続 (MUST-1)
func TestRecheck_ChatCompletedCodegenUploading_SubscribeContinues(t *testing.T) {
	t.Parallel()
	testCodegenInProgressRecheck(t, job.StatusUploading)
}

// ケース 3d: codegen cancel_requested → subscribe 継続 (MUST-1)
func TestRecheck_ChatCompletedCodegenCancelRequested_SubscribeContinues(t *testing.T) {
	t.Parallel()
	testCodegenInProgressRecheck(t, job.StatusCancelRequested)
}

func testCodegenInProgressRecheck(t *testing.T, codegenStatus job.Status) {
	t.Helper()

	msg := completedMsgWithMeta(map[string]any{
		"phase":          "chat_understanding_done",
		"codegen_job_id": "cjob-1",
	})
	codegenJob := job.Job{ID: "cjob-1", Type: job.TypeCodegen, Status: codegenStatus}

	events := make(chan infraredis.ChatEvent, 2)
	donePayload, _ := json.Marshal(map[string]any{"phase": "codegen_done", "codegen_job_id": "cjob-1"})
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventDone, Metadata: donePayload}
	close(events)

	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{j: codegenJob},
		storage:  &stubContentReader{},
		pubsub:   &stubStreamSubscriber{sub: infraredis.NewTestSubscription(events)},
		log:      newDiscardLogger(),
	}
	body := runHandler(t, h, "msg-r", "user-1")

	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done via subscribe, got %q", body)
	}
}

// ケース 4: codegen done → 即 codegen_done emit
func TestRecheck_ChatCompletedCodegenDone_EmitsCodegenDone(t *testing.T) {
	t.Parallel()

	msg := completedMsgWithMeta(map[string]any{
		"phase":          "chat_understanding_done",
		"codegen_job_id": "cjob-done",
	})
	codegenJob := job.Job{ID: "cjob-done", Type: job.TypeCodegen, Status: job.StatusDone}

	events := make(chan infraredis.ChatEvent)
	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{j: codegenJob},
		storage:  &stubContentReader{},
		pubsub:   &stubStreamSubscriber{sub: infraredis.NewTestSubscription(events)},
		log:      newDiscardLogger(),
	}
	body := runHandler(t, h, "msg-r", "user-1")

	if !strings.Contains(body, "event: done\n") {
		t.Fatalf("expected done event, got %q", body)
	}
	data := extractSSEData(t, body)
	var ev infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &ev); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(ev.Metadata, &m); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if m["phase"] != "codegen_done" {
		t.Errorf("metadata.phase: want codegen_done, got %v", m["phase"])
	}
	if m["codegen_job_id"] != "cjob-done" {
		t.Errorf("metadata.codegen_job_id: want cjob-done, got %v", m["codegen_job_id"])
	}
}

// ケース 5a: codegen failed
func TestRecheck_ChatCompletedCodegenFailed_EmitsCodegenFailed(t *testing.T) {
	t.Parallel()
	testCodegenTerminalRecheck(t, job.StatusFailed)
}

// ケース 5b: codegen dlq
func TestRecheck_ChatCompletedCodegenDLQ_EmitsCodegenFailed(t *testing.T) {
	t.Parallel()
	testCodegenTerminalRecheck(t, job.StatusDLQ)
}

// ケース 5c: codegen cancelled
func TestRecheck_ChatCompletedCodegenCancelled_EmitsCodegenFailed(t *testing.T) {
	t.Parallel()
	testCodegenTerminalRecheck(t, job.StatusCancelled)
}

func testCodegenTerminalRecheck(t *testing.T, codegenStatus job.Status) {
	t.Helper()

	msg := completedMsgWithMeta(map[string]any{
		"phase":          "chat_understanding_done",
		"codegen_job_id": "cjob-fail",
	})
	errMsg := "llm error"
	codegenJob := job.Job{
		ID: "cjob-fail", Type: job.TypeCodegen, Status: codegenStatus,
		Error: &errMsg, ErrorCode: ptr("ERR_CODEGEN_LLM"),
	}

	events := make(chan infraredis.ChatEvent)
	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{j: codegenJob},
		storage:  &stubContentReader{},
		pubsub:   &stubStreamSubscriber{sub: infraredis.NewTestSubscription(events)},
		log:      newDiscardLogger(),
	}
	body := runHandler(t, h, "msg-r", "user-1")

	if !strings.Contains(body, "event: failed\n") {
		t.Fatalf("expected failed event, got %q", body)
	}
	data := extractSSEData(t, body)
	var ev infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &ev); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(ev.Metadata, &m); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if m["phase"] != "codegen_failed" {
		t.Errorf("metadata.phase: want codegen_failed, got %v", m["phase"])
	}
}

// ケース 6: chat failed → 即 chat_failed
func TestRecheck_ChatFailed_EmitsChatFailed(t *testing.T) {
	t.Parallel()

	meta, _ := json.Marshal(map[string]any{"error_code": "ERR_CHAT_LLM", "error": "llm error"})
	failedMsg := chat.Message{
		ID:       "msg-f",
		UserID:   "user-1",
		Role:     chat.RoleAssistant,
		Status:   chat.StatusFailed,
		Metadata: meta,
	}

	events := make(chan infraredis.ChatEvent)
	h := &ChatHandler{
		messages: &stubMessageReader{initial: failedMsg, recheck: failedMsg},
		jobs:     &stubJobStore{},
		storage:  &stubContentReader{},
		pubsub:   &stubStreamSubscriber{sub: infraredis.NewTestSubscription(events)},
		log:      newDiscardLogger(),
	}
	body := runHandler(t, h, "msg-f", "user-1")

	if !strings.Contains(body, "event: failed\n") {
		t.Fatalf("expected failed event, got %q", body)
	}
	data := extractSSEData(t, body)
	var ev infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &ev); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if ev.ErrorCode != "ERR_CHAT_LLM" {
		t.Errorf("error_code: want ERR_CHAT_LLM, got %q", ev.ErrorCode)
	}
}

// ケース 7: chat completed, codegen_job_id 無し codegen_error 無し → chat_done
func TestRecheck_ChatCompletedButCodegenIDAbsent_EmitsChatDone(t *testing.T) {
	t.Parallel()

	msg := completedMsgWithMeta(map[string]any{"phase": "chat_done", "response_type": "chat_reply"})
	events := make(chan infraredis.ChatEvent)
	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{},
		storage:  &stubContentReader{payload: miniostore.ChatPayload{Content: "reply text"}},
		pubsub:   &stubStreamSubscriber{sub: infraredis.NewTestSubscription(events)},
		log:      newDiscardLogger(),
	}
	body := runHandler(t, h, "msg-r", "user-1")

	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done event, got %q", body)
	}
}

// ケース 8 (v4 / BLOCKER-N2): codegen_error あり → codegen_enqueue_failed
func TestRecheck_ChatCompletedCodegenEnqueueFailed_EmitsCodegenEnqueueFailed(t *testing.T) {
	t.Parallel()

	msg := completedMsgWithMeta(map[string]any{
		"phase":         "chat_done",
		"response_type": "code_request",
		"codegen_error": "create job failed: DB connection refused",
	})
	events := make(chan infraredis.ChatEvent)
	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{},
		storage:  &stubContentReader{},
		pubsub:   &stubStreamSubscriber{sub: infraredis.NewTestSubscription(events)},
		log:      newDiscardLogger(),
	}
	body := runHandler(t, h, "msg-r", "user-1")

	if !strings.Contains(body, "event: failed\n") {
		t.Fatalf("expected failed event, got %q", body)
	}
	data := extractSSEData(t, body)
	var ev infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &ev); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(ev.Metadata, &m); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if m["phase"] != "codegen_enqueue_failed" {
		t.Errorf("metadata.phase: want codegen_enqueue_failed, got %v", m["phase"])
	}
}

// MUST-4: GetJob が TypeCodegen 以外を返したら subscribe 継続
func TestRecheck_GetJobReturnsNonCodegenType_SubscribesContinue(t *testing.T) {
	t.Parallel()

	msg := completedMsgWithMeta(map[string]any{
		"phase":          "chat_understanding_done",
		"codegen_job_id": "wrong-type-job",
	})
	wrongTypeJob := job.Job{ID: "wrong-type-job", Type: job.TypeAnalyze, Status: job.StatusDone}

	events := make(chan infraredis.ChatEvent, 2)
	donePayload, _ := json.Marshal(map[string]any{"phase": "codegen_done", "codegen_job_id": "wrong-type-job"})
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventDone, Metadata: donePayload}
	close(events)

	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{j: wrongTypeJob},
		storage:  &stubContentReader{},
		pubsub:   &stubStreamSubscriber{sub: infraredis.NewTestSubscription(events)},
		log:      newDiscardLogger(),
	}
	body := runHandler(t, h, "msg-r", "user-1")

	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done via subscribe, got %q", body)
	}
}

// fall-through: meta{chat_understanding_done} → done{codegen_done}
func TestStreamFallthrough_ChatMetaThenCodegenDone(t *testing.T) {
	t.Parallel()

	pending := chat.Message{
		ID:     "msg-ft",
		UserID: "user-1",
		Role:   chat.RoleAssistant,
		Status: chat.StatusPending,
	}

	metaPayload, _ := json.Marshal(map[string]any{
		"phase":          "chat_understanding_done",
		"codegen_job_id": "cjob-2",
	})
	donePayload, _ := json.Marshal(map[string]any{
		"phase":          "codegen_done",
		"codegen_job_id": "cjob-2",
	})

	events := make(chan infraredis.ChatEvent, 3)
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventMeta, Metadata: metaPayload}
	events <- infraredis.ChatEvent{Type: infraredis.ChatEventDone, Metadata: donePayload}
	close(events)

	h, _ := makeChatHandlerWithStubs(pending, pending, events, nil)

	// auth context を維持したまま timeout を重ねる (runHandler と同じパターン)
	baseReq := newStreamRequest(t, "msg-ft", "user-1")
	ctx, cancel := context.WithTimeout(baseReq.Context(), 5*time.Second)
	defer cancel()
	req := baseReq.WithContext(ctx)
	rec := httptest.NewRecorder()
	h.handleChatMessageStream(rec, req)

	body := rec.Body.String()
	if !strings.Contains(body, "event: meta\n") {
		t.Errorf("expected meta event, got %q", body)
	}
	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done event, got %q", body)
	}
	// fall-through テストでは meta → done の順に複数イベントが来るため、
	// done イベントのデータ (最後の data 行) を確認する。
	data := extractLastSSEData(t, body)
	var ev infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &ev); err != nil {
		t.Fatalf("unmarshal done event: %v", err)
	}
	if ev.Type != infraredis.ChatEventDone {
		t.Errorf("last event type: want done, got %q", ev.Type)
	}
	var m map[string]any
	if err := json.Unmarshal(ev.Metadata, &m); err != nil {
		t.Fatalf("unmarshal done metadata: %v", err)
	}
	if m["phase"] != "codegen_done" {
		t.Errorf("done metadata.phase: want codegen_done, got %v", m["phase"])
	}
}

// ---- P1 fast-path: terminal な completed は subscribe しない ----
// chatgpt-codex-connector P1: Redis 一時障害時に既完了チャットの再接続が 500
// にならないことを保証する。recheck ケース 2 / 4 / 5 / 7 / 8 が該当。

// ケース 2 / 7 (chat_reply): codegen 不在 → Subscribe を呼ばずに done を emit。
func TestFastPath_CompletedChatReply_DoesNotSubscribe(t *testing.T) {
	t.Parallel()

	msg := completedMsgWithMeta(map[string]any{"phase": "chat_done", "response_type": "chat_reply"})
	sub := &stubStreamSubscriber{sub: infraredis.NewTestSubscription(make(chan infraredis.ChatEvent))}
	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{},
		storage:  &stubContentReader{payload: miniostore.ChatPayload{Content: "reply text"}},
		pubsub:   sub,
		log:      newDiscardLogger(),
	}

	body := runHandler(t, h, "msg-r", "user-1")
	if !strings.Contains(body, "event: done\n") {
		t.Fatalf("expected done event in fast-path, got %q", body)
	}
	if sub.calls != 0 {
		t.Errorf("expected 0 Subscribe calls in fast-path, got %d", sub.calls)
	}
}

// ケース 4 (codegen done): codegen 終了済み → Subscribe を呼ばずに codegen_done を emit。
func TestFastPath_CompletedCodegenDone_DoesNotSubscribe(t *testing.T) {
	t.Parallel()

	msg := completedMsgWithMeta(map[string]any{
		"phase":          "chat_understanding_done",
		"codegen_job_id": "cjob-fast",
	})
	codegenJob := job.Job{ID: "cjob-fast", Type: job.TypeCodegen, Status: job.StatusDone}
	sub := &stubStreamSubscriber{sub: infraredis.NewTestSubscription(make(chan infraredis.ChatEvent))}
	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{j: codegenJob},
		storage:  &stubContentReader{},
		pubsub:   sub,
		log:      newDiscardLogger(),
	}

	body := runHandler(t, h, "msg-r", "user-1")
	if !strings.Contains(body, "event: done\n") {
		t.Fatalf("expected done event in fast-path, got %q", body)
	}
	if sub.calls != 0 {
		t.Errorf("expected 0 Subscribe calls in fast-path, got %d", sub.calls)
	}
}

// Redis 一時障害下でも terminal な completed は 200 を返す。
// pubsub.Subscribe をエラーで返しても fast-path が先に応答完結させる。
func TestFastPath_CompletedSurvivesRedisOutage(t *testing.T) {
	t.Parallel()

	msg := completedMsgWithMeta(map[string]any{"phase": "chat_done", "response_type": "chat_reply"})
	sub := &stubStreamSubscriber{
		sub: infraredis.NewTestSubscription(make(chan infraredis.ChatEvent)),
		err: errors.New("redis: connection refused"),
	}
	h := &ChatHandler{
		messages: &stubMessageReader{initial: msg, recheck: msg},
		jobs:     &stubJobStore{},
		storage:  &stubContentReader{payload: miniostore.ChatPayload{Content: "reply text"}},
		pubsub:   sub,
		log:      newDiscardLogger(),
	}

	rec := httptest.NewRecorder()
	baseReq := newStreamRequest(t, "msg-r", "user-1")
	ctx, cancel := context.WithTimeout(baseReq.Context(), 5*time.Second)
	defer cancel()
	h.handleChatMessageStream(rec, baseReq.WithContext(ctx))

	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d, want %d (Redis 障害でも fast-path で 200 を返すべき)", rec.Code, http.StatusOK)
	}
	body := rec.Body.String()
	if !strings.Contains(body, "event: done\n") {
		t.Errorf("expected done event, got %q", body)
	}
	if sub.calls != 0 {
		t.Errorf("expected 0 Subscribe calls in fast-path, got %d", sub.calls)
	}
}
