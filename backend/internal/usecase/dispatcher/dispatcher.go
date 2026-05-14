// Package dispatcher orchestrates the bridge between persisted job rows
// (Postgres render_jobs) and the in-flight Redis job/result queues.
//
// Unlike the other internal/usecase/* packages this one intentionally
// depends on internal/infra/{redis,db/postgres}: its sole purpose is
// translating queued DB rows into Redis LPUSHes (and vice versa for
// results), so abstracting away the infra would only push the coupling
// somewhere else without a real boundary.
//
// Step 1 of the M1c refactor moves only the result-persist failure
// handler here. Subsequent steps will move the dispatch loop, result
// consumer, heartbeat, stale-lock reconciler, and the in-flight tracker
// so cmd/worker/main.go can shrink to wiring + signal handling.
package dispatcher

import (
	"context"

	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// resultPersistMaxAttempts caps how many times a single result message may be
// re-enqueued by HandleResultPersistFailure during a transient DB outage.
// Once the cap is reached we stop re-enqueuing and rely on stale-lock
// recovery to resolve the job; this prevents a sustained outage from piling
// duplicate result messages onto the queue indefinitely.
const resultPersistMaxAttempts = 5

// ResultPusher is the Redis result-queue seam used to re-enqueue a result
// message after a DB persist failure. *infraredis.Queue satisfies it.
type ResultPusher interface {
	PushResult(ctx context.Context, jobType string, msg infraredis.ResultMessage) error
}

// InflightRemover is the seam used to release a tracked job lease so the
// stale-lock reconciler can recover it. *InflightTracker (added in a
// later step) and the current cmd/worker inflightTracker both satisfy it.
type InflightRemover interface {
	Remove(id string)
}

// ErrorLogger captures the single slog method HandleResultPersistFailure
// calls. *slog.Logger satisfies it; defining it locally keeps the function
// unit-testable without standing up a real logger.
type ErrorLogger interface {
	Error(string, ...any)
}

// HandleResultPersistFailure is invoked when CompleteJob/FailJob returns a
// non-ErrNotFound error (typically a transient DB failure). Without this,
// the result message has already been popped from Redis and the job stays
// in running forever because the heartbeat keeps refreshing locked_at.
//
// Strategy: re-enqueue the result so a later consumer tick can retry the
// DB update, but bound the re-enqueue count by resultPersistMaxAttempts so
// a sustained outage cannot pile duplicate messages onto the queue. Once
// the cap is reached, or if the re-enqueue itself fails, release the lease
// so stale-lock recovery resolves the job (data on disk is lost for that
// attempt but the job no longer hangs and the result queue stays bounded).
func HandleResultPersistFailure(
	ctx context.Context,
	queue ResultPusher,
	inflight InflightRemover,
	jType string,
	msg *infraredis.ResultMessage,
	cause error,
	log ErrorLogger,
) {
	msg.PersistAttempts++
	if msg.PersistAttempts >= resultPersistMaxAttempts {
		log.Error("persist result requeue cap reached; releasing lease for stale-lock recovery",
			"job_id", msg.JobID,
			"attempt", msg.Attempt,
			"status", msg.Status,
			"persist_attempts", msg.PersistAttempts,
			"error", cause,
		)
		inflight.Remove(msg.JobID)
		return
	}
	log.Error("persist result failed; requeuing for retry",
		"job_id", msg.JobID,
		"attempt", msg.Attempt,
		"status", msg.Status,
		"persist_attempts", msg.PersistAttempts,
		"error", cause,
	)
	if pushErr := queue.PushResult(ctx, jType, *msg); pushErr != nil {
		log.Error("requeue result failed; releasing lease for stale-lock recovery",
			"job_id", msg.JobID,
			"attempt", msg.Attempt,
			"persist_attempts", msg.PersistAttempts,
			"error", pushErr,
		)
		inflight.Remove(msg.JobID)
	}
}
