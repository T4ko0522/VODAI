package codegen

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/domain/metering"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// jobPopTimeout bounds how long a single BRPOP blocks on the codegen job
// queue before the loop checks ctx.Done().
const jobPopTimeout = 5 * time.Second

// Executor pulls codegen jobs from Redis, runs the LLM via Service, persists
// the validated JobOutput to CodegenStore, and pushes a ResultMessage so the
// dispatcher's result consumer can transition the render_jobs row.
//
// The executor never touches render_jobs directly: all DB writes flow through
// the result consumer to keep the codegen path on the same attempt-tracking
// and stale-lock recovery semantics as analyze jobs.
//
// Error code value semantics are preserved exactly as before this extraction:
// the LLM failure path uses job.CodegenLLMErrorCode (集約済 / H-R4) while the
// input-decode and persist-failure paths use the inline "ERR_CODEGEN_INPUT"
// and "ERR_CODEGEN_PERSIST" strings that H-R4 left unmigrated. Promoting
// those two to job.* constants is intentional follow-up work for a future
// H-R4 完了パッチ to keep this commit a pure extract (no value changes).
type Executor struct {
	queue *infraredis.Queue
	store *infraredis.CodegenStore
	svc   *Service
	log   *slog.Logger
}

// NewExecutor constructs a codegen executor.
func NewExecutor(queue *infraredis.Queue, store *infraredis.CodegenStore, svc *Service, log *slog.Logger) *Executor {
	return &Executor{queue: queue, store: store, svc: svc, log: log}
}

// Run consumes jobs from vodai:jobs:codegen until ctx is cancelled.
func (e *Executor) Run(ctx context.Context) {
	const jType = string(job.TypeCodegen)
	for {
		if ctx.Err() != nil {
			return
		}
		msg, err := e.queue.PopJob(ctx, jType, jobPopTimeout)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			e.log.Error("pop codegen job failed", "error", err)
			continue
		}
		if msg == nil {
			continue
		}
		e.executeJob(ctx, msg)
	}
}

func (e *Executor) executeJob(ctx context.Context, msg *infraredis.JobMessage) {
	var input JobInput
	if err := json.Unmarshal(msg.Input, &input); err != nil {
		e.log.Error("decode codegen input failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		e.pushFailure(ctx, msg, "ERR_CODEGEN_INPUT", err.Error())
		return
	}

	// Attribute downstream LLM usage_events to this job's user/project.
	ctx = metering.WithSubject(ctx, metering.Subject{
		UserID:    input.UserID,
		ProjectID: input.ProjectID,
	})

	out, err := e.svc.Run(ctx, input)
	if err != nil {
		e.log.Warn("codegen execution failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		e.pushFailure(ctx, msg, job.CodegenLLMErrorCode, err.Error())
		return
	}

	if err := e.store.SaveJSON(ctx, msg.JobID, out); err != nil {
		// Persisting the result is required for the frontend to consume
		// it. Treat a save failure as a job failure so the user sees a
		// clear retryable state instead of a "done" job with no payload.
		e.log.Error("save codegen result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		e.pushFailure(ctx, msg, "ERR_CODEGEN_PERSIST", err.Error())
		return
	}

	if err := e.queue.PushResult(ctx, string(job.TypeCodegen), infraredis.ResultMessage{
		JobID:   msg.JobID,
		Attempt: msg.Attempt,
		Status:  "done",
	}); err != nil {
		e.log.Error("push codegen done result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}
}

func (e *Executor) pushFailure(ctx context.Context, msg *infraredis.JobMessage, errCode, errMsg string) {
	if err := e.queue.PushResult(ctx, string(job.TypeCodegen), infraredis.ResultMessage{
		JobID:     msg.JobID,
		Attempt:   msg.Attempt,
		Status:    "failed",
		Error:     errMsg,
		ErrorCode: errCode,
	}); err != nil {
		e.log.Error("push codegen failed result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}
}
