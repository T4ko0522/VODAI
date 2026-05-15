package dispatcher

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// M1b BLOCKER-N1 不変条件:
// "done" 受信時に DB は確定済みでなければならない。そのため
// `publishCodegenLifecycle` は CompleteJob / FailJob 成功後にのみ呼ばれる。
// 単体テストでは publish が成功時/失敗時にどんな ChatEvent を作るかを検証する。

type stubJobGetter struct {
	j   job.Job
	err error
}

func (s *stubJobGetter) GetJob(_ context.Context, _ string) (job.Job, error) {
	if s.err != nil {
		return job.Job{}, s.err
	}
	return s.j, nil
}

type stubChatPublisher struct {
	calls   int
	lastMsg string
	lastEv  infraredis.ChatEvent
	err     error
}

func (s *stubChatPublisher) Publish(_ context.Context, messageID string, ev infraredis.ChatEvent) error {
	s.calls++
	s.lastMsg = messageID
	s.lastEv = ev
	return s.err
}

func codegenJobWithAssistant(id, assistantMessageID string) job.Job {
	in, _ := json.Marshal(map[string]string{"assistant_message_id": assistantMessageID})
	return job.Job{ID: id, Type: job.TypeCodegen, Input: in}
}

func TestPublishCodegenLifecycle_DoneEmitsChatDoneEvent(t *testing.T) {
	t.Parallel()
	getter := &stubJobGetter{j: codegenJobWithAssistant("cg-1", "asst-1")}
	pub := &stubChatPublisher{}
	msg := &infraredis.ResultMessage{JobID: "cg-1", Attempt: 1, Status: "done"}

	publishCodegenLifecycle(t.Context(), getter, pub, newDiscardLogger(), msg, "codegen_done", "", "")

	if pub.calls != 1 {
		t.Fatalf("Publish must be called exactly once on done; got %d", pub.calls)
	}
	if pub.lastMsg != "asst-1" {
		t.Errorf("Publish target: got %q, want %q", pub.lastMsg, "asst-1")
	}
	if pub.lastEv.Type != infraredis.ChatEventDone {
		t.Errorf("event type: got %q, want %q", pub.lastEv.Type, infraredis.ChatEventDone)
	}
	var meta map[string]any
	if err := json.Unmarshal(pub.lastEv.Metadata, &meta); err != nil {
		t.Fatalf("unmarshal metadata: %v", err)
	}
	if meta["phase"] != "codegen_done" {
		t.Errorf("metadata.phase: got %v, want codegen_done", meta["phase"])
	}
	if meta["codegen_job_id"] != "cg-1" {
		t.Errorf("metadata.codegen_job_id: got %v, want cg-1", meta["codegen_job_id"])
	}
}

func TestPublishCodegenLifecycle_FailedEmitsChatFailedEvent(t *testing.T) {
	t.Parallel()
	getter := &stubJobGetter{j: codegenJobWithAssistant("cg-2", "asst-2")}
	pub := &stubChatPublisher{}
	msg := &infraredis.ResultMessage{JobID: "cg-2", Attempt: 1, Status: "failed"}

	publishCodegenLifecycle(t.Context(), getter, pub, newDiscardLogger(), msg,
		"codegen_failed", "ERR_CODEGEN_LLM", "llm timeout")

	if pub.calls != 1 {
		t.Fatalf("Publish must be called once on failed; got %d", pub.calls)
	}
	if pub.lastEv.Type != infraredis.ChatEventFailed {
		t.Errorf("event type: got %q, want %q", pub.lastEv.Type, infraredis.ChatEventFailed)
	}
	if pub.lastEv.ErrorCode != "ERR_CODEGEN_LLM" {
		t.Errorf("error_code: got %q, want ERR_CODEGEN_LLM", pub.lastEv.ErrorCode)
	}
}

func TestPublishCodegenLifecycle_GetJobErrorSkipsPublish(t *testing.T) {
	t.Parallel()
	getter := &stubJobGetter{err: errors.New("db down")}
	pub := &stubChatPublisher{}
	msg := &infraredis.ResultMessage{JobID: "cg-3", Attempt: 1, Status: "done"}

	publishCodegenLifecycle(t.Context(), getter, pub, newDiscardLogger(), msg, "codegen_done", "", "")

	if pub.calls != 0 {
		t.Errorf("Publish must NOT be called when GetJob fails; got %d", pub.calls)
	}
}

func TestPublishCodegenLifecycle_EmptyAssistantMessageIDSkipsPublish(t *testing.T) {
	t.Parallel()
	in, _ := json.Marshal(map[string]string{"assistant_message_id": ""})
	getter := &stubJobGetter{j: job.Job{ID: "cg-4", Type: job.TypeCodegen, Input: in}}
	pub := &stubChatPublisher{}
	msg := &infraredis.ResultMessage{JobID: "cg-4", Attempt: 1, Status: "done"}

	publishCodegenLifecycle(t.Context(), getter, pub, newDiscardLogger(), msg, "codegen_done", "", "")

	if pub.calls != 0 {
		t.Errorf("Publish must NOT be called when AssistantMessageID is empty; got %d", pub.calls)
	}
}
