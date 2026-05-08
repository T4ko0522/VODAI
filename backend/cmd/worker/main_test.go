package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

type stubJobMaxAttemptsGetter struct {
	calls int
	job   job.Job
	err   error
}

func (s *stubJobMaxAttemptsGetter) GetJob(_ context.Context, _ string) (job.Job, error) {
	s.calls++
	if s.err != nil {
		return job.Job{}, s.err
	}
	return s.job, nil
}

func newDiscardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

type recordingChatMessageFailer struct {
	calls       int
	lastID      string
	lastAttempt int
	lastMeta    json.RawMessage
	err         error
}

func (f *recordingChatMessageFailer) MarkFailed(_ context.Context, id string, expectedAttempt int, metadata json.RawMessage) (chat.Message, error) {
	f.calls++
	f.lastID = id
	f.lastAttempt = expectedAttempt
	f.lastMeta = metadata
	if f.err != nil {
		return chat.Message{}, f.err
	}
	return chat.Message{}, nil
}

type recordingChatEventPublisher struct {
	calls  int
	events []infraredis.ChatEvent
}

func (f *recordingChatEventPublisher) Publish(_ context.Context, _ string, event infraredis.ChatEvent) error {
	f.calls++
	f.events = append(f.events, event)
	return nil
}

type recordingChatResultPusher struct {
	calls int
	msgs  []infraredis.ResultMessage
}

func (f *recordingChatResultPusher) PushResult(_ context.Context, _ string, msg infraredis.ResultMessage) error {
	f.calls++
	f.msgs = append(f.msgs, msg)
	return nil
}

func TestResolveChatMaxAttempts(t *testing.T) {
	t.Parallel()
	log := newDiscardLogger()

	t.Run("uses MaxAttempts from message when positive", func(t *testing.T) {
		t.Parallel()
		msg := &infraredis.JobMessage{JobID: "job-1", MaxAttempts: 5}
		if got := resolveChatMaxAttempts(context.Background(), nil, msg, log); got != 5 {
			t.Fatalf("got %d, want 5", got)
		}
	})

	t.Run("falls back to constant when MaxAttempts is zero and jobRepo is nil", func(t *testing.T) {
		t.Parallel()
		msg := &infraredis.JobMessage{JobID: "job-1"}
		if got := resolveChatMaxAttempts(context.Background(), nil, msg, log); got != chatJobMaxAttemptsFallback {
			t.Fatalf("got %d, want %d", got, chatJobMaxAttemptsFallback)
		}
	})

	t.Run("uses DB MaxAttempts when message lacks it", func(t *testing.T) {
		t.Parallel()
		repo := &stubJobMaxAttemptsGetter{job: job.Job{ID: "job-1", MaxAttempts: 7}}
		msg := &infraredis.JobMessage{JobID: "job-1"}
		got := resolveChatMaxAttempts(context.Background(), repo, msg, log)
		if got != 7 {
			t.Fatalf("got %d, want 7", got)
		}
		if repo.calls != 1 {
			t.Errorf("GetJob calls: got %d, want 1", repo.calls)
		}
	})

	t.Run("falls back to constant when DB row has zero MaxAttempts", func(t *testing.T) {
		t.Parallel()
		repo := &stubJobMaxAttemptsGetter{job: job.Job{ID: "job-1", MaxAttempts: 0}}
		msg := &infraredis.JobMessage{JobID: "job-1"}
		if got := resolveChatMaxAttempts(context.Background(), repo, msg, log); got != chatJobMaxAttemptsFallback {
			t.Fatalf("got %d, want %d", got, chatJobMaxAttemptsFallback)
		}
	})

	t.Run("falls back to constant when DB lookup fails", func(t *testing.T) {
		t.Parallel()
		repo := &stubJobMaxAttemptsGetter{err: errors.New("db down")}
		msg := &infraredis.JobMessage{JobID: "job-1"}
		if got := resolveChatMaxAttempts(context.Background(), repo, msg, log); got != chatJobMaxAttemptsFallback {
			t.Fatalf("got %d, want %d", got, chatJobMaxAttemptsFallback)
		}
	})

	t.Run("skips DB lookup when message MaxAttempts is positive", func(t *testing.T) {
		t.Parallel()
		repo := &stubJobMaxAttemptsGetter{job: job.Job{ID: "job-1", MaxAttempts: 99}}
		msg := &infraredis.JobMessage{JobID: "job-1", MaxAttempts: 5}
		if got := resolveChatMaxAttempts(context.Background(), repo, msg, log); got != 5 {
			t.Fatalf("got %d, want 5", got)
		}
		if repo.calls != 0 {
			t.Errorf("GetJob must not be called when message MaxAttempts is set; got %d calls", repo.calls)
		}
	})
}

func TestHandleChatAttemptFailureSurfacesTerminalOnFinalAttempt(t *testing.T) {
	t.Parallel()
	msgRepo := &recordingChatMessageFailer{}
	pubsub := &recordingChatEventPublisher{}
	queue := &recordingChatResultPusher{}
	msg := &infraredis.JobMessage{JobID: "job-1", Attempt: 3, MaxAttempts: 3}

	handleChatAttemptFailure(
		context.Background(),
		queue,
		msgRepo,
		nil,
		pubsub,
		msg,
		"asst-1",
		7,
		"ERR_CHAT_LLM",
		"boom",
		newDiscardLogger(),
	)

	if msgRepo.calls != 1 {
		t.Errorf("MarkFailed calls: got %d, want 1", msgRepo.calls)
	}
	if msgRepo.lastAttempt != 7 {
		t.Errorf("MarkFailed expectedAttempt: got %d, want 7", msgRepo.lastAttempt)
	}
	if pubsub.calls != 1 {
		t.Errorf("Publish calls: got %d, want 1", pubsub.calls)
	}
	if queue.calls != 1 {
		t.Errorf("PushResult calls: got %d, want 1", queue.calls)
	}
	if len(pubsub.events) == 1 && pubsub.events[0].Type != infraredis.ChatEventFailed {
		t.Errorf("event type: got %s, want %s", pubsub.events[0].Type, infraredis.ChatEventFailed)
	}
	if len(queue.msgs) == 1 && queue.msgs[0].Status != "failed" {
		t.Errorf("result status: got %s, want failed", queue.msgs[0].Status)
	}
}

func TestHandleChatAttemptFailureSuppressesTerminalOnIntermediateAttempt(t *testing.T) {
	t.Parallel()
	msgRepo := &recordingChatMessageFailer{}
	pubsub := &recordingChatEventPublisher{}
	queue := &recordingChatResultPusher{}
	msg := &infraredis.JobMessage{JobID: "job-1", Attempt: 1, MaxAttempts: 3}

	handleChatAttemptFailure(
		context.Background(),
		queue,
		msgRepo,
		nil,
		pubsub,
		msg,
		"asst-1",
		1,
		"ERR_CHAT_LLM",
		"transient",
		newDiscardLogger(),
	)

	if msgRepo.calls != 0 {
		t.Errorf("MarkFailed must NOT be called on intermediate attempt; got %d", msgRepo.calls)
	}
	if pubsub.calls != 0 {
		t.Errorf("Publish must NOT be called on intermediate attempt; got %d", pubsub.calls)
	}
	if queue.calls != 1 {
		t.Errorf("PushResult must be called once to drive consumer requeue; got %d", queue.calls)
	}
}

// A delayed final-attempt failure that finds the row already advanced (e.g. a
// newer retry generation has taken over) must NOT publish a terminal failed
// event — that would clobber the active subscriber for the newer attempt.
// MarkFailed is still attempted with the old expectedAttempt and returns
// ErrNotFound, after which we silently push a failed result so this stale
// job row exits running.
func TestHandleChatAttemptFailureSuppressesPublishWhenMarkFailedIsStale(t *testing.T) {
	t.Parallel()
	msgRepo := &recordingChatMessageFailer{err: postgres.ErrNotFound}
	pubsub := &recordingChatEventPublisher{}
	queue := &recordingChatResultPusher{}
	msg := &infraredis.JobMessage{JobID: "job-1", Attempt: 3, MaxAttempts: 3}

	handleChatAttemptFailure(
		context.Background(),
		queue,
		msgRepo,
		nil,
		pubsub,
		msg,
		"asst-1",
		1,
		"ERR_CHAT_LLM",
		"stale",
		newDiscardLogger(),
	)

	if msgRepo.calls != 1 {
		t.Errorf("MarkFailed must be attempted once; got %d", msgRepo.calls)
	}
	if pubsub.calls != 0 {
		t.Errorf("Publish must NOT be called when MarkFailed found a stale attempt; got %d", pubsub.calls)
	}
	if queue.calls != 1 {
		t.Errorf("PushResult must still drive the job out of running; got %d", queue.calls)
	}
}

type failingChatResultPusher struct {
	calls int
	err   error
}

func (f *failingChatResultPusher) PushResult(_ context.Context, _ string, _ infraredis.ResultMessage) error {
	f.calls++
	return f.err
}

type recordingInflightRemover struct {
	calls   int
	lastID  string
	removed []string
}

func (r *recordingInflightRemover) Remove(id string) {
	r.calls++
	r.lastID = id
	r.removed = append(r.removed, id)
}

func TestHandleResultPersistFailureRequeuesUnderCap(t *testing.T) {
	t.Parallel()
	queue := &recordingChatResultPusher{}
	inflight := &recordingInflightRemover{}
	msg := &infraredis.ResultMessage{JobID: "job-1", Attempt: 1, Status: "done"}

	handleResultPersistFailure(
		context.Background(),
		queue,
		inflight,
		"codegen",
		msg,
		errors.New("transient db error"),
		newDiscardLogger(),
	)

	if queue.calls != 1 {
		t.Fatalf("PushResult calls: got %d, want 1", queue.calls)
	}
	if msg.PersistAttempts != 1 {
		t.Errorf("PersistAttempts: got %d, want 1", msg.PersistAttempts)
	}
	if len(queue.msgs) == 1 && queue.msgs[0].PersistAttempts != 1 {
		t.Errorf("queued PersistAttempts: got %d, want 1", queue.msgs[0].PersistAttempts)
	}
	if inflight.calls != 0 {
		t.Errorf("Remove must NOT be called while under cap; got %d", inflight.calls)
	}
}

func TestHandleResultPersistFailureReleasesAtCap(t *testing.T) {
	t.Parallel()
	queue := &recordingChatResultPusher{}
	inflight := &recordingInflightRemover{}
	// One increment short of the cap so the next call hits it.
	msg := &infraredis.ResultMessage{
		JobID:           "job-1",
		Attempt:         1,
		Status:          "failed",
		PersistAttempts: resultPersistMaxAttempts - 1,
	}

	handleResultPersistFailure(
		context.Background(),
		queue,
		inflight,
		"codegen",
		msg,
		errors.New("persistent db error"),
		newDiscardLogger(),
	)

	if queue.calls != 0 {
		t.Errorf("PushResult must NOT be called once cap is reached; got %d", queue.calls)
	}
	if inflight.calls != 1 {
		t.Fatalf("Remove must be called once at cap; got %d", inflight.calls)
	}
	if inflight.lastID != "job-1" {
		t.Errorf("Remove id: got %q, want %q", inflight.lastID, "job-1")
	}
	if msg.PersistAttempts != resultPersistMaxAttempts {
		t.Errorf("PersistAttempts at cap: got %d, want %d", msg.PersistAttempts, resultPersistMaxAttempts)
	}
}

func TestHandleResultPersistFailureFallsBackOnPushError(t *testing.T) {
	t.Parallel()
	queue := &failingChatResultPusher{err: errors.New("redis down")}
	inflight := &recordingInflightRemover{}
	msg := &infraredis.ResultMessage{JobID: "job-1", Attempt: 1, Status: "done"}

	handleResultPersistFailure(
		context.Background(),
		queue,
		inflight,
		"codegen",
		msg,
		errors.New("transient db error"),
		newDiscardLogger(),
	)

	if queue.calls != 1 {
		t.Errorf("PushResult must be attempted once before falling back; got %d", queue.calls)
	}
	if inflight.calls != 1 {
		t.Errorf("Remove must be called when PushResult fails; got %d", inflight.calls)
	}
}
