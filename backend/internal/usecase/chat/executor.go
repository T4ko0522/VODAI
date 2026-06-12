package chat

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/codegen"
)

// jobPopTimeout bounds how long a single BRPOP blocks on the
// chat_understanding job queue before the loop checks ctx.Done().
const jobPopTimeout = 5 * time.Second

// codegenMaxAttemptsFromChat caps automatic retries for codegen jobs that
// the chat_understanding executor enqueues. Mirrors the constant in the API
// ChatHandler so the two enqueue paths agree.
const codegenMaxAttemptsFromChat = 3

// maxInjectedPreferences bounds how many stored preferences are injected
// into the chat understanding prompt (decayed-weight desc) to keep the
// prompt size predictable.
const maxInjectedPreferences = 20

// Executor pulls chat_understanding jobs from Redis, runs the conversation
// understanding LLM via Service, persists the validated body to MinIO,
// marks the chat_messages row completed, and pushes a ResultMessage so the
// dispatcher's result consumer can transition the render_jobs row.
//
// On any failure path the executor pushes a "failed" ResultMessage so the
// render_jobs row exits running. Only the final attempt records the error
// on chat_messages.metadata and publishes a terminal SSE failure; earlier
// attempts are requeued without showing a false terminal state to the user.
//
// Streaming chunk publication to Redis Pub/Sub is added in a later SSE
// step (implementation-order #25); for now the body is delivered as a
// single payload at completion.
type Executor struct {
	queue    *infraredis.Queue
	storage  *miniostore.ChatStorage
	msgRepo  *postgres.ChatMessageRepository
	pubsub   *infraredis.ChatPubSub
	svc      *Service
	jobRepo  *postgres.JobRepository
	prefRepo *postgres.PreferenceRepository
	log      *slog.Logger
}

// NewExecutor constructs a chat_understanding executor.
func NewExecutor(
	queue *infraredis.Queue,
	storage *miniostore.ChatStorage,
	msgRepo *postgres.ChatMessageRepository,
	pubsub *infraredis.ChatPubSub,
	svc *Service,
	jobRepo *postgres.JobRepository,
	prefRepo *postgres.PreferenceRepository,
	log *slog.Logger,
) *Executor {
	return &Executor{
		queue:    queue,
		storage:  storage,
		msgRepo:  msgRepo,
		pubsub:   pubsub,
		svc:      svc,
		jobRepo:  jobRepo,
		prefRepo: prefRepo,
		log:      log,
	}
}

// Run consumes jobs from vodai:jobs:chat_understanding until ctx is cancelled.
func (e *Executor) Run(ctx context.Context) {
	const jType = string(job.TypeChatUnderstanding)
	for {
		if ctx.Err() != nil {
			return
		}
		msg, err := e.queue.PopJob(ctx, jType, jobPopTimeout)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			e.log.Error("pop chat job failed", "error", err)
			continue
		}
		if msg == nil {
			continue
		}
		e.executeJob(ctx, msg)
	}
}

// fetchPreferences loads the user's top stored preferences for prompt
// injection. Preferences are an enhancement, not a dependency: any failure
// is logged and the chat proceeds without injection.
func (e *Executor) fetchPreferences(ctx context.Context, jobID, userID string) []llm.PreferenceContext {
	if e.prefRepo == nil {
		return nil
	}

	items, err := e.prefRepo.TopByUser(ctx, userID, maxInjectedPreferences)
	if err != nil {
		e.log.Warn("fetch preferences failed; continuing without injection",
			"job_id", jobID, "user_id", userID, "error", err)
		return nil
	}
	if len(items) == 0 {
		return nil
	}

	prefs := make([]llm.PreferenceContext, 0, len(items))
	for _, item := range items {
		prefs = append(prefs, llm.PreferenceContext{
			Title:           item.Title,
			Content:         item.Content,
			EffectiveWeight: item.EffectiveWeight,
		})
	}
	return prefs
}

func (e *Executor) executeJob(ctx context.Context, msg *infraredis.JobMessage) {
	var input chat.JobInput
	if err := json.Unmarshal(msg.Input, &input); err != nil {
		e.log.Error("decode chat input failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		PushFailure(ctx, e.queue, msg, job.ChatInputErrorCode, err.Error(), e.log)
		return
	}

	// pending → streaming. The streamingMsg.Attempt value is the
	// authoritative retry generation for everything that follows: storage key,
	// MarkCompleted, and any MarkFailed for this attempt's failures. A
	// MarkStreaming error means the row was not advanced, so the row is at
	// whatever attempt the previous successful MarkStreaming (if any) left
	// it. On a retried job (msg.Attempt > 1) that is typically >= 1, so a
	// hardcoded 0 here would make the final-attempt MarkFailed mismatch and
	// silently drop as stale, leaving the message in a non-terminal state
	// (typically streaming) even though retries have been exhausted. Re-read
	// the row to learn the current attempt; if the lookup itself fails, fall
	// back to 0 — the worst case is one orphan terminal-failure miss, but
	// the job result is still pushed so render_jobs exits running.
	streamingMsg, err := e.msgRepo.MarkStreaming(ctx, input.AssistantMessageID)
	if err != nil {
		e.log.Error("mark streaming failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		expectedAttempt := 0
		if existing, fetchErr := e.msgRepo.GetByID(ctx, input.AssistantMessageID, input.UserID); fetchErr == nil {
			expectedAttempt = existing.Attempt
		} else {
			e.log.Warn("fetch chat message after MarkStreaming failure failed; using attempt=0",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", fetchErr)
		}
		HandleAttemptFailure(ctx, e.queue, e.msgRepo, e.jobRepo, e.pubsub, msg, input.AssistantMessageID, expectedAttempt, job.ChatDBErrorCode, err.Error(), e.log)
		return
	}
	messageAttempt := streamingMsg.Attempt

	var workspace llm.WorkspaceContext
	if len(input.Workspace) > 0 {
		if err := json.Unmarshal(input.Workspace, &workspace); err != nil {
			e.log.Warn("decode workspace failed; continuing with empty workspace",
				"job_id", msg.JobID, "error", err)
		}
	}

	result, err := e.svc.Run(ctx, llm.ChatRequest{
		UserMessage: input.UserMessage,
		Workspace:   workspace,
		ProjectID:   input.ProjectID,
		UserID:      input.UserID,
		Preferences: e.fetchPreferences(ctx, msg.JobID, input.UserID),
	})
	if err != nil {
		e.log.Warn("chat understanding llm failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		HandleAttemptFailure(ctx, e.queue, e.msgRepo, e.jobRepo, e.pubsub, msg, input.AssistantMessageID, messageAttempt, job.ChatLLMErrorCode, err.Error(), e.log)
		return
	}

	key := miniostore.ChatMessageAttemptKey(input.UserID, input.ProjectID, input.ConversationID, input.AssistantMessageID, messageAttempt)
	payload := miniostore.ChatPayload{
		Content:      result.Chat.Content,
		ResponseType: string(result.Chat.ResponseType),
	}
	if result.Chat.Requirements != nil {
		raw, marshalErr := json.Marshal(result.Chat.Requirements)
		if marshalErr == nil {
			payload.Requirements = raw
		}
	}
	if len(result.Chat.RelevantFiles) > 0 {
		payload.RelevantFiles = result.Chat.RelevantFiles
	}

	if err := e.storage.Save(ctx, key, payload); err != nil {
		e.log.Error("save chat result failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		HandleAttemptFailure(ctx, e.queue, e.msgRepo, e.jobRepo, e.pubsub, msg, input.AssistantMessageID, messageAttempt, job.ChatPersistErrorCode, err.Error(), e.log)
		return
	}

	completedMeta := map[string]any{
		"response_type": string(result.Chat.ResponseType),
	}
	if result.Chat.Requirements != nil {
		completedMeta["requirements"] = result.Chat.Requirements
	}
	if len(result.Chat.RelevantFiles) > 0 {
		completedMeta["relevant_files"] = result.Chat.RelevantFiles
	}

	// code_request: enqueue a codegen job and surface the codegen_job_id
	// (or codegen_error) on the assistant message metadata. Failure here
	// does not roll back the chat reply — the user still sees the
	// natural-language response.
	if result.Chat.ResponseType == llm.ResponseTypeCodeRequest && result.Chat.Requirements != nil {
		var workspaceForCodegen llm.WorkspaceContext
		if len(input.Workspace) > 0 {
			_ = json.Unmarshal(input.Workspace, &workspaceForCodegen)
		}
		codegenInput := codegen.JobInput{
			UserID:        input.UserID,
			ProjectID:     input.ProjectID,
			Workspace:     workspaceForCodegen,
			Requirements:  *result.Chat.Requirements,
			RelevantFiles: result.Chat.RelevantFiles,
		}
		codegenInputJSON, marshalErr := json.Marshal(codegenInput)
		if marshalErr != nil {
			e.log.Error("marshal codegen input failed",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", marshalErr)
			completedMeta["codegen_error"] = marshalErr.Error()
		} else {
			created, createErr := e.jobRepo.CreateJob(ctx, postgres.CreateJobParams{
				UserID:      input.UserID,
				ProjectID:   input.ProjectID,
				Type:        job.TypeCodegen,
				Status:      job.StatusQueued,
				Priority:    0,
				MaxAttempts: codegenMaxAttemptsFromChat,
				Input:       codegenInputJSON,
			})
			if createErr != nil {
				e.log.Error("enqueue codegen from chat failed",
					"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", createErr)
				completedMeta["codegen_error"] = createErr.Error()
			} else {
				e.log.Info("codegen enqueued from chat",
					"chat_job_id", msg.JobID,
					"codegen_job_id", created.ID,
					"message_id", input.AssistantMessageID,
				)
				completedMeta["codegen_job_id"] = created.ID
			}
		}
	}

	metaJSON, marshalErr := json.Marshal(completedMeta)
	if marshalErr != nil {
		// completedMeta は string キーの map なので通常 Marshal は失敗しないが、
		// 失敗時に nil を NOT NULL 制約に流すと DB エラーが silent になる。
		e.log.Error("marshal completed metadata failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", marshalErr)
		PushFailure(ctx, e.queue, msg, job.ChatDBErrorCode, marshalErr.Error(), e.log)
		return
	}
	if _, err := e.msgRepo.MarkCompleted(ctx, input.AssistantMessageID, messageAttempt, key, metaJSON); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			// Stale: a newer attempt has already advanced or completed the
			// row, so this attempt's body must not become visible. Remove
			// the orphan Storage object and exit quietly — do not publish
			// a failure (it would override the newer generation's result)
			// and do not mark failed (same reason). Still push a failed
			// result so this job row transitions out of running.
			if delErr := e.storage.Delete(ctx, key); delErr != nil {
				e.log.Warn("delete stale chat attempt body failed",
					"job_id", msg.JobID, "message_id", input.AssistantMessageID, "key", key, "error", delErr)
			}
			e.log.Warn("mark completed discarded for stale chat attempt",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "attempt", messageAttempt)
			PushFailure(ctx, e.queue, msg, job.ChatDBErrorCode, err.Error(), e.log)
			return
		}
		// Non-stale failure: the UPDATE almost certainly never reached the
		// DB, so the row is still streaming with no content_storage_key
		// pointer at this body. The next retry writes to a fresh attempt
		// key, leaving this attempt's object reachable from neither the
		// row nor StorageKeysByConversation — a permanent reaper-invisible
		// orphan. Best-effort delete to avoid the leak; if the rare case
		// "UPDATE applied but ack lost" actually happened, the user can
		// re-send to recover.
		e.log.Error("mark completed failed; falling back to failed result",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		if delErr := e.storage.Delete(ctx, key); delErr != nil {
			e.log.Warn("delete unreferenced chat attempt body failed",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "key", key, "error", delErr)
		}
		// Only publish a terminal failed event on the final job attempt so
		// in-progress retries don't surface a false failure.
		if msg.Attempt >= ResolveMaxAttempts(ctx, e.jobRepo, msg, e.log) {
			PublishFailed(ctx, e.pubsub, input.AssistantMessageID, job.ChatDBErrorCode, err.Error(), e.log)
		}
		PushFailure(ctx, e.queue, msg, job.ChatDBErrorCode, err.Error(), e.log)
		return
	}

	// Notify any active SSE subscribers so they can close immediately
	// instead of waiting for the next poll. New subscribers connecting
	// after this point pick up status=completed from DB and read the
	// body from Storage.
	doneEvent := infraredis.ChatEvent{
		Type:     infraredis.ChatEventDone,
		Status:   "completed",
		Content:  result.Chat.Content,
		Metadata: metaJSON,
	}
	if err := e.pubsub.Publish(ctx, input.AssistantMessageID, doneEvent); err != nil {
		e.log.Warn("publish chat done event failed",
			"message_id", input.AssistantMessageID, "error", err)
	}

	if err := e.queue.PushResult(ctx, string(job.TypeChatUnderstanding), infraredis.ResultMessage{
		JobID:   msg.JobID,
		Attempt: msg.Attempt,
		Status:  "done",
	}); err != nil {
		e.log.Error("push chat done result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}

	e.log.Info("chat understanding done",
		"job_id", msg.JobID,
		"message_id", input.AssistantMessageID,
		"response_type", result.Chat.ResponseType,
	)
}
