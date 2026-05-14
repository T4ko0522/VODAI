package chat

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// fallbackMaxAttempts is consulted only when JobMessage.MaxAttempts is unset
// AND the DB lookup for the row fails. The API always populates MaxAttempts
// so this should never trigger for a healthy producer; we keep it purely as
// a safety net to avoid an infinite retry loop on a malformed payload.
//
// Error codes used by these helpers (ERR_PERMANENT_CHAT_INPUT /
// ERR_TRANSIENT_CHAT_LLM / ERR_TRANSIENT_CHAT_PERSIST / ERR_TRANSIENT_CHAT_DB)
// live in internal/domain/job/error_code.go (job.ChatInputErrorCode etc.) so
// that producers and consumers share a single source of truth — see the
// H-R4 集約コミット.
const fallbackMaxAttempts = 3

// MessageFailer captures the single ChatMessageRepository method we need to
// record a terminal failure. Defining it as an interface keeps the handler
// unit-testable without standing up Postgres. expectedAttempt scopes the
// transition to the failing retry generation.
type MessageFailer interface {
	MarkFailed(ctx context.Context, id string, expectedAttempt int, metadata json.RawMessage) (chat.Message, error)
}

// EventPublisher is the Pub/Sub seam used to surface terminal failures to
// active SSE subscribers.
type EventPublisher interface {
	Publish(ctx context.Context, messageID string, event infraredis.ChatEvent) error
}

// ResultPusher is the Redis result-queue seam used to transition the
// render_jobs row out of running.
type ResultPusher interface {
	PushResult(ctx context.Context, jobType string, msg infraredis.ResultMessage) error
}

// MaxAttemptsGetter is the JobRepository.GetJob seam used by ResolveMaxAttempts
// to fall back to the DB row when JobMessage.MaxAttempts is missing. Defining
// it as an interface keeps the DB-backed fallback path unit-testable without
// standing up Postgres.
type MaxAttemptsGetter interface {
	GetJob(ctx context.Context, id string) (job.Job, error)
}

// ErrorLogger captures the single slog method used by helpers that only log
// failure paths. *slog.Logger satisfies it.
type ErrorLogger interface {
	Error(string, ...any)
}

// WarnErrorLogger extends ErrorLogger with Warn for the handler that records
// both transient (warn) and stale-attempt (warn) outcomes.
type WarnErrorLogger interface {
	Error(string, ...any)
	Warn(string, ...any)
}

// PublishFailed sends a terminal failed ChatEvent to active SSE subscribers.
// Errors from the publish call are logged but not returned: a failed publish
// is non-fatal because subscribers will pick up the terminal status from the
// DB on their next poll.
func PublishFailed(
	ctx context.Context,
	pubsub EventPublisher,
	messageID, errCode, errMsg string,
	log ErrorLogger,
) {
	if err := pubsub.Publish(ctx, messageID, infraredis.ChatEvent{
		Type:      infraredis.ChatEventFailed,
		Status:    "failed",
		Error:     errMsg,
		ErrorCode: errCode,
	}); err != nil {
		log.Error("publish chat failed event failed",
			"message_id", messageID, "error", err)
	}
}

// HandleAttemptFailure decides whether the current chat attempt is the final
// retry. On the final attempt it records a terminal failure on chat_messages
// (only when MarkFailed actually transitioned the row, so a stale-attempt
// drop does not surface a false failure to subscribers of a newer retry
// generation), publishes a failed SSE event, and pushes a failed result so
// the render_jobs row exits running. On intermediate attempts only the
// failed result is pushed; the consumer's RequeueRunningJob path then
// schedules the next retry.
func HandleAttemptFailure(
	ctx context.Context,
	queue ResultPusher,
	msgRepo MessageFailer,
	jobRepo MaxAttemptsGetter,
	pubsub EventPublisher,
	msg *infraredis.JobMessage,
	messageID string,
	expectedAttempt int,
	errCode, errMsg string,
	log WarnErrorLogger,
) {
	maxAttempts := ResolveMaxAttempts(ctx, jobRepo, msg, log)
	if msg.Attempt >= maxAttempts {
		// Only publish to SSE subscribers when MarkFailed actually
		// transitioned the row. A stale-attempt drop must not surface a
		// failed event, otherwise the active subscriber for the newer
		// retry generation sees a false terminal state.
		if failMessage(ctx, msgRepo, messageID, expectedAttempt, errCode, errMsg, log) {
			PublishFailed(ctx, pubsub, messageID, errCode, errMsg, log)
		}
	} else {
		log.Warn("chat attempt failed; retry pending",
			"job_id", msg.JobID,
			"message_id", messageID,
			"attempt", msg.Attempt,
			"max_attempts", maxAttempts,
			"error_code", errCode,
			"error", errMsg,
		)
	}
	PushFailure(ctx, queue, msg, errCode, errMsg, log)
}

// ResolveMaxAttempts returns the authoritative max_attempts for a chat job.
// JobMessage.MaxAttempts is preferred (no DB round-trip on the hot failure
// path); when the producer omitted it we fall back to the DB row so the
// worker's "is this the final attempt?" decision agrees with the result
// consumer's RequeueRunningJob SQL guard. The fallbackMaxAttempts constant
// is the last-resort safety net so a malformed payload cannot loop forever.
//
// A DB lookup failure is logged at Error (not Warn): falling back to the
// constant when the DB has a divergent max_attempts re-introduces the
// SQL-guard mismatch this function exists to prevent (e.g. DB row says
// max_attempts=5 → SQL guard allows requeue at attempt=4, but worker uses
// fallback=3 and treats attempt=3 as final). Treating it as an error
// surfaces the inconsistency for operator follow-up.
func ResolveMaxAttempts(
	ctx context.Context,
	jobRepo MaxAttemptsGetter,
	msg *infraredis.JobMessage,
	log ErrorLogger,
) int {
	if msg.MaxAttempts > 0 {
		return msg.MaxAttempts
	}
	if jobRepo == nil {
		return fallbackMaxAttempts
	}
	found, err := jobRepo.GetJob(ctx, msg.JobID)
	if err != nil {
		log.Error("chat job max_attempts lookup failed; using fallback may diverge from SQL guard",
			"job_id", msg.JobID, "error", err)
		return fallbackMaxAttempts
	}
	if found.MaxAttempts <= 0 {
		return fallbackMaxAttempts
	}
	return found.MaxAttempts
}

// failMessage records a terminal failure on chat_messages. Returns true when
// the row was transitioned, false when the update was discarded because the
// attempt is stale (a newer retry generation has overtaken it) or another
// error occurred. Callers use the boolean to decide whether to publish a
// terminal SSE event — a stale drop must not be surfaced to subscribers of
// the newer attempt.
func failMessage(
	ctx context.Context,
	msgRepo MessageFailer,
	messageID string,
	expectedAttempt int,
	errCode, errMsg string,
	log WarnErrorLogger,
) bool {
	meta, _ := json.Marshal(map[string]any{
		"error_code": errCode,
		"error":      errMsg,
	})
	if _, err := msgRepo.MarkFailed(ctx, messageID, expectedAttempt, meta); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			log.Warn("mark chat message failed discarded for stale attempt",
				"message_id", messageID, "attempt", expectedAttempt)
			return false
		}
		log.Error("mark chat message failed failed",
			"message_id", messageID, "error", err)
		return false
	}
	return true
}

// PushFailure pushes a "failed" ResultMessage onto the chat_understanding
// result queue so the dispatcher's result consumer transitions the
// render_jobs row out of running.
func PushFailure(
	ctx context.Context,
	queue ResultPusher,
	msg *infraredis.JobMessage,
	errCode, errMsg string,
	log ErrorLogger,
) {
	if err := queue.PushResult(ctx, string(job.TypeChatUnderstanding), infraredis.ResultMessage{
		JobID:     msg.JobID,
		Attempt:   msg.Attempt,
		Status:    "failed",
		Error:     errMsg,
		ErrorCode: errCode,
	}); err != nil {
		log.Error("push chat failed result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}
}
