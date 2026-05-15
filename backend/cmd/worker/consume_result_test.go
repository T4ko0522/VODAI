package main

// T-01b: consumeResult の codegen publish テスト
//
// 前提: at-implementer は consumeResult の引数に chatPubSub chatEventPublisher を追加し、
//       jType == job.TypeCodegen の場合に publishCodegenLifecycleToChat を呼ぶよう実装する。
//       また publishCodegenLifecycleToChat の repo 引数は jobGetter interface を受け取る。
//       下記テストはそれらの interface 化が完了した状態でコンパイルされる。
//
// 現時点では consumeResult が concrete 型 (*infraredis.Queue, *postgres.JobRepository) を
// 受け取っているため、これらのテストは Red (コンパイルエラー) となる。
// コンパイルエラーが at-implementer への interface 化シグナルとして機能する。

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// ---- stubs / helpers for T-01b ----

// orderedJobCompleter は CompleteJob / FailJob の呼び出し順序を記録する stub。
// BLOCKER-N1 invariant: publish は CompleteJob/FailJob 成功後のみ行うことを検証。
// seq は orderedChatPublisher と同じポインタを共有することで操作の全順序を追跡する。
type orderedJobCompleter struct {
	seq         *[]string // orderedChatPublisher.seq と共有するポインタ
	completeErr error
	failErr     error
}

func (s *orderedJobCompleter) CompleteJob(_ context.Context, _ string, _ int, _ time.Time) (job.Job, error) {
	*s.seq = append(*s.seq, "complete")
	return job.Job{}, s.completeErr
}

func (s *orderedJobCompleter) FailJob(_ context.Context, _ string, _ int, _ time.Time, _, _ string) (job.Job, error) {
	*s.seq = append(*s.seq, "fail")
	return job.Job{}, s.failErr
}

func (s *orderedJobCompleter) RequeueRunningJob(_ context.Context, _ string, _ int, _ time.Time, _, _ string) (postgres.RetryJobResult, error) {
	*s.seq = append(*s.seq, "requeue")
	return postgres.RetryJobResult{}, nil
}

// orderedChatPublisher は Publish の呼び出しを seq に記録する stub。
// CompleteJob の後に publish が行われることを orderedJobCompleter と合わせて確認する。
type orderedChatPublisher struct {
	seq    *[]string // orderedJobCompleter.seq と共有するポインタ
	events []infraredis.ChatEvent
}

func (p *orderedChatPublisher) Publish(_ context.Context, _ string, event infraredis.ChatEvent) error {
	*p.seq = append(*p.seq, "publish")
	p.events = append(p.events, event)
	return nil
}

// stubJobGetterWithInput は GetJob を実装し AssistantMessageID 付きの JobInput を返す stub。
type stubJobGetterWithInput struct {
	assistantMessageID string
	err                error
}

func (s *stubJobGetterWithInput) GetJob(_ context.Context, id string) (job.Job, error) {
	if s.err != nil {
		return job.Job{}, s.err
	}
	input, _ := json.Marshal(map[string]string{
		"assistant_message_id": s.assistantMessageID,
	})
	return job.Job{ID: id, Type: job.TypeCodegen, Input: input}, nil
}

// stubResultQueue は PopResult を制御する stub。
// T-01b テストでは consumeResult がキューからメッセージを取得するパスを stub する。
type stubResultQueue struct {
	msg *infraredis.ResultMessage
	err error
}

func (q *stubResultQueue) PopResult(_ context.Context, _ string, _ time.Duration) (*infraredis.ResultMessage, error) {
	return q.msg, q.err
}

func (q *stubResultQueue) PushResult(_ context.Context, _ string, _ infraredis.ResultMessage) error {
	return nil
}

// ---- T-01b-c1: codegen done + AssistantMessageID あり → ChatStream に publish ----
//
// NOTE: consumeResult の signature が interface 化されたら下記テストのコンパイルエラーが解消する。
// 現時点では compile error = Red 状態。

func TestConsumeResult_CodegenDone_PublishesToChatStream_WhenAssistantMessageIDPresent(t *testing.T) {
	t.Parallel()

	seq := make([]string, 0, 4)
	completer := &orderedJobCompleter{seq: &seq}
	publisher := &orderedChatPublisher{seq: &seq}
	getter := &stubJobGetterWithInput{assistantMessageID: "asst-001"}

	msg := &infraredis.ResultMessage{
		JobID:   "cg-001",
		Attempt: 1,
		Status:  "done",
	}
	queue := &stubResultQueue{msg: msg}
	inflight := &recordingInflightRemover{}

	// T-01b で追加される chatPubSub 引数付き consumeResult を呼ぶ。
	// interface 化前: コンパイルエラー (Red)
	// interface 化後: テストが通る (Green)
	consumeResult(
		t.Context(),
		completer, // jobResultCompleter interface (未定義 → Red)
		getter,    // jobGetter interface (未定義 → Red)
		queue,     // resultPopper interface (未定義 → Red)
		inflight,
		publisher, // chatEventPublisher (既定義)
		string(job.TypeCodegen),
		newDiscardLogger(),
	)

	if len(seq) < 2 {
		t.Fatalf("expected at least 2 operations (complete + publish), got %v", seq)
	}
	if seq[0] != "complete" {
		t.Errorf("first operation must be complete, got %q", seq[0])
	}
	if seq[len(seq)-1] != "publish" {
		t.Errorf("last operation must be publish, got %q", seq[len(seq)-1])
	}
	if publisher.events[0].Type != infraredis.ChatEventDone {
		t.Errorf("published event type: got %q, want done", publisher.events[0].Type)
	}
	// MUST-T1: metadata.phase と codegen_job_id の検証
	var doneMeta struct {
		Phase        string `json:"phase"`
		CodegenJobID string `json:"codegen_job_id"`
	}
	if err := json.Unmarshal(publisher.events[0].Metadata, &doneMeta); err != nil {
		t.Fatalf("unmarshal done event metadata: %v", err)
	}
	if doneMeta.Phase != "codegen_done" {
		t.Errorf("metadata.phase: got %q, want codegen_done", doneMeta.Phase)
	}
	if doneMeta.CodegenJobID != "cg-001" {
		t.Errorf("metadata.codegen_job_id: got %q, want cg-001", doneMeta.CodegenJobID)
	}
}

// T-01b-c2: codegen done + AssistantMessageID なし → publish スキップ

func TestConsumeResult_CodegenDone_SkipsPublish_WhenAssistantMessageIDEmpty(t *testing.T) {
	t.Parallel()

	seq := make([]string, 0, 4)
	completer := &orderedJobCompleter{seq: &seq}
	publisher := &orderedChatPublisher{seq: &seq}
	getter := &stubJobGetterWithInput{assistantMessageID: ""} // empty → skip

	msg := &infraredis.ResultMessage{JobID: "cg-002", Attempt: 1, Status: "done"}
	queue := &stubResultQueue{msg: msg}
	inflight := &recordingInflightRemover{}

	consumeResult(
		t.Context(),
		completer,
		getter,
		queue,
		inflight,
		publisher,
		string(job.TypeCodegen),
		newDiscardLogger(),
	)

	if len(publisher.events) != 0 {
		t.Errorf("publish must be skipped when AssistantMessageID is empty; got %d events", len(publisher.events))
	}
}

// T-01b-c3: codegen done → CompleteJob 後に publish (呼び出し順序 BLOCKER-N1)

func TestConsumeResult_CodegenDone_PublishOrderIsAfterCompleteJob(t *testing.T) {
	t.Parallel()

	seq := make([]string, 0, 4)
	completer := &orderedJobCompleter{seq: &seq}
	publisher := &orderedChatPublisher{seq: &seq}
	getter := &stubJobGetterWithInput{assistantMessageID: "asst-003"}

	msg := &infraredis.ResultMessage{JobID: "cg-003", Attempt: 1, Status: "done"}
	queue := &stubResultQueue{msg: msg}
	inflight := &recordingInflightRemover{}

	consumeResult(
		t.Context(),
		completer,
		getter,
		queue,
		inflight,
		publisher,
		string(job.TypeCodegen),
		newDiscardLogger(),
	)

	// seq が ["complete", ..., "publish"] であることを確認
	completeIdx := -1
	publishIdx := -1
	for i, op := range seq {
		if op == "complete" {
			completeIdx = i
		}
		if op == "publish" {
			publishIdx = i
		}
	}
	if completeIdx == -1 {
		t.Fatal("CompleteJob must be called")
	}
	if publishIdx == -1 {
		t.Fatal("Publish must be called")
	}
	if publishIdx <= completeIdx {
		t.Errorf("Publish (%d) must come after CompleteJob (%d)", publishIdx, completeIdx)
	}
}

// T-01b-c4: codegen done + CompleteJob 失敗 → publish しない

func TestConsumeResult_CodegenDone_SkipsPublish_WhenCompleteJobFails(t *testing.T) {
	t.Parallel()

	seq := make([]string, 0, 4)
	completer := &orderedJobCompleter{seq: &seq, completeErr: errStub}
	publisher := &orderedChatPublisher{seq: &seq}
	getter := &stubJobGetterWithInput{assistantMessageID: "asst-004"}

	msg := &infraredis.ResultMessage{JobID: "cg-004", Attempt: 1, Status: "done"}
	queue := &stubResultQueue{msg: msg}
	inflight := &recordingInflightRemover{}

	consumeResult(
		t.Context(),
		completer,
		getter,
		queue,
		inflight,
		publisher,
		string(job.TypeCodegen),
		newDiscardLogger(),
	)

	if len(publisher.events) != 0 {
		t.Errorf("publish must be skipped when CompleteJob fails; got %d events", len(publisher.events))
	}
}

// T-01b-c5: codegen failed → ChatStream に failed publish

func TestConsumeResult_CodegenFailed_PublishesFailedToChatStream(t *testing.T) {
	t.Parallel()

	seq := make([]string, 0, 4)
	completer := &orderedJobCompleter{seq: &seq}
	publisher := &orderedChatPublisher{seq: &seq}
	getter := &stubJobGetterWithInput{assistantMessageID: "asst-005"}

	msg := &infraredis.ResultMessage{
		JobID:     "cg-005",
		Attempt:   1,
		Status:    "failed",
		ErrorCode: "ERR_CODEGEN_LLM",
		Error:     "llm timeout",
	}
	queue := &stubResultQueue{msg: msg}
	inflight := &recordingInflightRemover{}

	consumeResult(
		t.Context(),
		completer,
		getter,
		queue,
		inflight,
		publisher,
		string(job.TypeCodegen),
		newDiscardLogger(),
	)

	if len(publisher.events) == 0 {
		t.Fatal("Publish must be called for codegen failed")
	}
	lastEv := publisher.events[len(publisher.events)-1]
	if lastEv.Type != infraredis.ChatEventFailed {
		t.Errorf("published event type: got %q, want failed", lastEv.Type)
	}
	// MUST-T1: metadata.phase の検証 (failed 経路は codegen_job_id を含まない)
	var failedMeta struct {
		Phase string `json:"phase"`
	}
	if err := json.Unmarshal(lastEv.Metadata, &failedMeta); err != nil {
		t.Fatalf("unmarshal failed event metadata: %v", err)
	}
	if failedMeta.Phase != "codegen_failed" {
		t.Errorf("metadata.phase: got %q, want codegen_failed", failedMeta.Phase)
	}
}

// T-01b-c6: chat job (non-codegen) → publish しない

func TestConsumeResult_NonCodegenJob_SkipsPublish(t *testing.T) {
	t.Parallel()

	seq := make([]string, 0, 4)
	completer := &orderedJobCompleter{seq: &seq}
	publisher := &orderedChatPublisher{seq: &seq}
	getter := &stubJobGetterWithInput{assistantMessageID: "asst-006"}

	msg := &infraredis.ResultMessage{JobID: "chat-001", Attempt: 1, Status: "done"}
	queue := &stubResultQueue{msg: msg}
	inflight := &recordingInflightRemover{}

	// jType = TypeChatUnderstanding → publish しない
	consumeResult(
		t.Context(),
		completer,
		getter,
		queue,
		inflight,
		publisher,
		string(job.TypeChatUnderstanding),
		newDiscardLogger(),
	)

	if len(publisher.events) != 0 {
		t.Errorf("publish must be skipped for non-codegen job; got %d events", len(publisher.events))
	}
}

// ---- T-01b-p: publishCodegenLifecycleToChat のエラー処理 ----

// T-01b-p1: GetJob 失敗 → warn ログ + 処理継続 (panic なし)

func TestPublishCodegenLifecycleToChat_GetJobFails_LogsAndContinues(t *testing.T) {
	t.Parallel()

	getter := &stubJobGetterWithInput{err: errStub}
	publisher := &recordingChatEventPublisher{}

	// panic せずに return することを確認。
	// publish は呼ばれない (AssistantMessageID が取得できないため)。
	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("publishCodegenLifecycleToChat panicked: %v", r)
		}
	}()
	publishCodegenLifecycleToChat(
		t.Context(),
		getter,
		publisher,
		&infraredis.ResultMessage{JobID: "cg-err", Status: "done"},
		"codegen_done",
		"",
		"",
		newDiscardLogger(),
	)

	if publisher.calls != 0 {
		t.Errorf("Publish must NOT be called when GetJob fails; got %d calls", publisher.calls)
	}
}

// T-01b-p2: Unmarshal 失敗 → warn ログ + 処理継続

func TestPublishCodegenLifecycleToChat_UnmarshalFails_LogsAndContinues(t *testing.T) {
	t.Parallel()

	// GetJob は成功するが Input が不正 JSON
	getter := &stubInvalidInputJobGetter{}
	publisher := &recordingChatEventPublisher{}

	defer func() {
		if r := recover(); r != nil {
			t.Fatalf("publishCodegenLifecycleToChat panicked: %v", r)
		}
	}()
	publishCodegenLifecycleToChat(
		t.Context(),
		getter,
		publisher,
		&infraredis.ResultMessage{JobID: "cg-bad-json", Status: "done"},
		"codegen_done",
		"",
		"",
		newDiscardLogger(),
	)

	if publisher.calls != 0 {
		t.Errorf("Publish must NOT be called when Input unmarshal fails; got %d calls", publisher.calls)
	}
}

// stubInvalidInputJobGetter は不正 JSON の Input を持つ Job を返す。
type stubInvalidInputJobGetter struct{}

func (s *stubInvalidInputJobGetter) GetJob(_ context.Context, id string) (job.Job, error) {
	return job.Job{ID: id, Type: job.TypeCodegen, Input: json.RawMessage(`not json`)}, nil
}

// errStub は汎用エラー stub。
var errStub = errStubType("stub error")

type errStubType string

func (e errStubType) Error() string { return string(e) }
