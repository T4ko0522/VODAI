package main

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"

	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

func newDiscardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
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
		t.Context(),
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
		t.Context(),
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
		t.Context(),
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
