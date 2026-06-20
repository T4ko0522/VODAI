package chat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/domain/metering"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/codegen"
)

const (
	executorErrInputCode       = "ERR_CHAT_INPUT"
	executorErrLLMCode         = "ERR_CHAT_LLM"
	executorErrPersistCode     = "ERR_CHAT_PERSIST"
	executorErrDBCode          = "ERR_CHAT_DB"
	executorCodegenMaxAttempts = 3

	// executorErrCodegenEnqueueCode は codegen ジョブの作成 (marshal / enqueue)
	// に失敗したことを表す公開エラーコード。生の Go error 文字列を metadata /
	// SSE に載せると内部実装が漏洩するため、詳細はログにのみ残し、wire へは
	// このコードを渡す。
	executorErrCodegenEnqueueCode = "ERR_CHAT_CODEGEN_ENQUEUE"

	// jobPopTimeout bounds how long a single BRPOP blocks on the
	// chat_understanding job queue before the loop checks ctx.Done().
	jobPopTimeout = 5 * time.Second
)

// maxInjectedPreferences bounds how many stored preferences are injected
// into the chat understanding prompt (decayed-weight desc) to keep the
// prompt size predictable.
const maxInjectedPreferences = 20

// publicChatErrorMessage maps an internal chat error code to a generic,
// user-safe message. Raw error details (LLM/DB/storage internals) are logged
// at the call sites and at Debug in the failure sinks, but never placed on
// the wire / chat_messages.metadata, to avoid leaking internal implementation.
func publicChatErrorMessage(code string) string {
	switch code {
	case executorErrInputCode:
		return "リクエストが不正です"
	case executorErrLLMCode:
		return "AI 応答の生成に失敗しました"
	case executorErrPersistCode:
		return "メッセージの保存に失敗しました"
	default:
		return "処理中にエラーが発生しました"
	}
}

// MessageRepository is the chat_messages persistence seam used by Executor.
type MessageRepository interface {
	MarkStreaming(ctx context.Context, id string) (chat.Message, error)
	MarkCompleted(ctx context.Context, id string, expectedAttempt int, contentStorageKey string, metadata json.RawMessage) (chat.Message, error)
	MarkFailed(ctx context.Context, id string, expectedAttempt int, metadata json.RawMessage) (chat.Message, error)
	GetByID(ctx context.Context, id, userID string) (chat.Message, error)
}

// EventPublisher sends lifecycle events to SSE subscribers.
type EventPublisher interface {
	Publish(ctx context.Context, messageID string, event infraredis.ChatEvent) error
}

// CodegenEnqueuer creates codegen jobs in the DB.
type CodegenEnqueuer interface {
	CreateJob(ctx context.Context, p postgres.CreateJobParams) (job.Job, error)
}

// PreferenceProvider returns stored user preferences for prompt injection.
type PreferenceProvider interface {
	TopByUser(ctx context.Context, userID string, limit int) ([]postgres.PreferenceItem, error)
}

// executorStorage is the MinIO seam used by Executor for chat payload persistence.
type executorStorage interface {
	Save(ctx context.Context, key string, payload miniostore.ChatPayload) error
	Delete(ctx context.Context, key string) error
}

// executorJobQueue は Executor が依存する Redis キュー操作 (BRPOP / 結果 push)。
type executorJobQueue interface {
	PopJob(ctx context.Context, jobType string, timeout time.Duration) (*infraredis.JobMessage, error)
	PushResult(ctx context.Context, jobType string, msg infraredis.ResultMessage) error
}

// executorMaxAttemptsGetter fetches the max_attempts for a job from DB.
type executorMaxAttemptsGetter interface {
	GetJob(ctx context.Context, id string) (job.Job, error)
}

// executorLogger is the logging seam for Executor.
type executorLogger interface {
	Debug(string, ...any)
	Info(string, ...any)
	Warn(string, ...any)
	Error(string, ...any)
}

// Executor runs a chat_understanding job end-to-end:
// decode input → LLM → persist → publish SSE events → push result message.
type Executor struct {
	queue          executorJobQueue
	storage        executorStorage
	msgRepo        MessageRepository
	publisher      EventPublisher
	svc            *Service
	maxAttempts    executorMaxAttemptsGetter
	enqueuer       CodegenEnqueuer
	preferences    PreferenceProvider
	log            executorLogger
	marshalCodegen func(any) ([]byte, error) // seam for testing marshal failure injection
}

// NewExecutor creates an Executor wired with the provided dependencies.
func NewExecutor(
	queue executorJobQueue,
	storage executorStorage,
	msgRepo MessageRepository,
	publisher EventPublisher,
	svc *Service,
	maxAttempts executorMaxAttemptsGetter,
	enqueuer CodegenEnqueuer,
	preferences PreferenceProvider,
	log executorLogger,
) *Executor {
	return &Executor{
		queue:          queue,
		storage:        storage,
		msgRepo:        msgRepo,
		publisher:      publisher,
		svc:            svc,
		maxAttempts:    maxAttempts,
		enqueuer:       enqueuer,
		preferences:    preferences,
		log:            log,
		marshalCodegen: json.Marshal,
	}
}

// Run consumes jobs from vodai:jobs:chat_understanding until ctx is cancelled.
// main.go から `go executor.Run(ctx)` で起動する。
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
		e.Execute(ctx, msg)
	}
}

// fetchPreferences loads the user's top stored preferences for prompt
// injection. Preferences are an enhancement, not a dependency: any failure
// is logged and the chat proceeds without injection.
func (e *Executor) fetchPreferences(ctx context.Context, jobID, userID string) []llm.PreferenceContext {
	if e.preferences == nil {
		return nil
	}

	items, err := e.preferences.TopByUser(ctx, userID, maxInjectedPreferences)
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

// Execute processes a single chat_understanding job message.
func (e *Executor) Execute(ctx context.Context, msg *infraredis.JobMessage) {
	var input chat.JobInput
	if err := json.Unmarshal(msg.Input, &input); err != nil {
		e.log.Error("decode chat input failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
		e.pushChatFailure(ctx, msg, executorErrInputCode, err.Error())
		return
	}

	// Attribute downstream LLM usage_events to this job's user/project. The
	// LLM client reads this subject when it records llm_tokens.
	ctx = metering.WithSubject(ctx, metering.Subject{
		UserID:    input.UserID,
		ProjectID: input.ProjectID,
	})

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
		e.handleAttemptFailure(ctx, msg, input.AssistantMessageID, expectedAttempt, executorErrDBCode, err.Error())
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
		e.handleAttemptFailure(ctx, msg, input.AssistantMessageID, messageAttempt, executorErrLLMCode, err.Error())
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
		e.handleAttemptFailure(ctx, msg, input.AssistantMessageID, messageAttempt, executorErrPersistCode, err.Error())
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

	// code_request: enqueue a codegen job. On success only publish Meta (no Done),
	// because Done will arrive via the codegen result consumer when codegen finishes.
	// On failure, surface the error in metadata so the SSE recheck machine can
	// emit a codegen_enqueue_failed event (case 8).
	codegenEnqueued := false
	if result.Chat.ResponseType == llm.ResponseTypeCodeRequest && result.Chat.Requirements != nil {
		var workspaceForCodegen llm.WorkspaceContext
		if len(input.Workspace) > 0 {
			_ = json.Unmarshal(input.Workspace, &workspaceForCodegen)
		}
		codegenInput := codegen.JobInput{
			UserID:             input.UserID,
			ProjectID:          input.ProjectID,
			Workspace:          workspaceForCodegen,
			Requirements:       *result.Chat.Requirements,
			RelevantFiles:      result.Chat.RelevantFiles,
			AssistantMessageID: input.AssistantMessageID,
		}
		codegenInputJSON, marshalErr := e.marshalCodegen(codegenInput)
		if marshalErr != nil {
			e.log.Error("marshal codegen input failed",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", marshalErr)
			completedMeta["codegen_error"] = executorErrCodegenEnqueueCode
		} else {
			created, createErr := e.enqueuer.CreateJob(ctx, postgres.CreateJobParams{
				UserID:      input.UserID,
				ProjectID:   input.ProjectID,
				Type:        job.TypeCodegen,
				Status:      job.StatusQueued,
				Priority:    0,
				MaxAttempts: executorCodegenMaxAttempts,
				Input:       codegenInputJSON,
			})
			if createErr != nil {
				e.log.Error("enqueue codegen from chat failed",
					"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", createErr)
				completedMeta["codegen_error"] = executorErrCodegenEnqueueCode
			} else {
				e.log.Info("codegen enqueued from chat",
					"chat_job_id", msg.JobID,
					"codegen_job_id", created.ID,
					"message_id", input.AssistantMessageID,
				)
				completedMeta["codegen_job_id"] = created.ID
				codegenEnqueued = true
			}
		}
	}

	metaJSON, marshalErr := json.Marshal(completedMeta)
	if marshalErr != nil {
		e.log.Error("marshal completed metadata failed",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", marshalErr)
		e.pushChatFailure(ctx, msg, executorErrDBCode, marshalErr.Error())
		return
	}

	if _, err := e.msgRepo.MarkCompleted(ctx, input.AssistantMessageID, messageAttempt, key, metaJSON); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			if delErr := e.storage.Delete(ctx, key); delErr != nil {
				e.log.Warn("delete stale chat attempt body failed",
					"job_id", msg.JobID, "message_id", input.AssistantMessageID, "key", key, "error", delErr)
			}
			e.log.Warn("mark completed discarded for stale chat attempt",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "attempt", messageAttempt)
			e.pushChatFailure(ctx, msg, executorErrDBCode, fmt.Sprintf("stale attempt: %v", err))
			return
		}
		e.log.Error("mark completed failed; falling back to failed result",
			"job_id", msg.JobID, "message_id", input.AssistantMessageID, "error", err)
		if delErr := e.storage.Delete(ctx, key); delErr != nil {
			e.log.Warn("delete unreferenced chat attempt body failed",
				"job_id", msg.JobID, "message_id", input.AssistantMessageID, "key", key, "error", delErr)
		}
		if msg.Attempt >= e.resolveMaxAttempts(ctx, msg) {
			e.publishFailed(ctx, input.AssistantMessageID, executorErrDBCode, err.Error())
		}
		e.pushChatFailure(ctx, msg, executorErrDBCode, err.Error())
		return
	}

	// v3 invariant: code_request + successful enqueue → Meta only, no Done.
	// Done will be published by the codegen result consumer when codegen completes.
	// metaJSON (DB 永続化用) には phase を含めない。SSE wire 専用の metaEventPayload
	// に phase を付与することで §9.3 invariant を満たす。
	if codegenEnqueued {
		metaWireMap := map[string]any{
			"phase":         "chat_understanding_done",
			"response_type": string(result.Chat.ResponseType),
		}
		if cid, ok := completedMeta["codegen_job_id"]; ok {
			metaWireMap["codegen_job_id"] = cid
		}
		metaEventPayload, _ := json.Marshal(metaWireMap)
		metaEvent := infraredis.ChatEvent{
			Type:     infraredis.ChatEventMeta,
			Status:   "completed",
			Metadata: metaEventPayload,
		}
		if err := e.publisher.Publish(ctx, input.AssistantMessageID, metaEvent); err != nil {
			e.log.Warn("publish chat meta event failed",
				"message_id", input.AssistantMessageID, "error", err)
		}
	} else {
		// chat_reply / needs_clarification / code_request with enqueue failure:
		// publish Done with phase and optional codegen_error.
		doneMetaMap := map[string]any{
			"phase": "chat_done",
		}
		if codegenErr, ok := completedMeta["codegen_error"]; ok {
			doneMetaMap["codegen_error"] = codegenErr
		}
		doneMeta, _ := json.Marshal(doneMetaMap)
		doneEvent := infraredis.ChatEvent{
			Type:     infraredis.ChatEventDone,
			Status:   "completed",
			Content:  result.Chat.Content,
			Metadata: doneMeta,
		}
		if err := e.publisher.Publish(ctx, input.AssistantMessageID, doneEvent); err != nil {
			e.log.Warn("publish chat done event failed",
				"message_id", input.AssistantMessageID, "error", err)
		}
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

func (e *Executor) handleAttemptFailure(
	ctx context.Context,
	msg *infraredis.JobMessage,
	messageID string,
	expectedAttempt int,
	errCode, errMsg string,
) {
	maxAttempts := e.resolveMaxAttempts(ctx, msg)
	if msg.Attempt >= maxAttempts {
		if e.failMessage(ctx, messageID, expectedAttempt, errCode, errMsg) {
			e.publishFailed(ctx, messageID, errCode, errMsg)
		}
	} else {
		e.log.Warn("chat attempt failed; retry pending",
			"job_id", msg.JobID,
			"message_id", messageID,
			"attempt", msg.Attempt,
			"max_attempts", maxAttempts,
			"error_code", errCode,
			"error", errMsg,
		)
	}
	e.pushChatFailure(ctx, msg, errCode, errMsg)
}

func (e *Executor) resolveMaxAttempts(ctx context.Context, msg *infraredis.JobMessage) int {
	const fallback = 3
	if msg.MaxAttempts > 0 {
		return msg.MaxAttempts
	}
	found, err := e.maxAttempts.GetJob(ctx, msg.JobID)
	if err != nil {
		e.log.Error("chat job max_attempts lookup failed; using fallback",
			"job_id", msg.JobID, "error", err)
		return fallback
	}
	if found.MaxAttempts <= 0 {
		return fallback
	}
	return found.MaxAttempts
}

func (e *Executor) failMessage(ctx context.Context, messageID string, expectedAttempt int, errCode, errMsg string) bool {
	// 生エラーは公開しない。chat_messages.metadata には公開コード + 汎用文言のみ。
	e.log.Debug("chat failure detail (not exposed on wire)",
		"message_id", messageID, "error_code", errCode, "error", errMsg)
	meta, _ := json.Marshal(map[string]any{
		"error_code": errCode,
		"error":      publicChatErrorMessage(errCode),
	})
	if _, err := e.msgRepo.MarkFailed(ctx, messageID, expectedAttempt, meta); err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			e.log.Warn("mark chat message failed discarded for stale attempt",
				"message_id", messageID, "attempt", expectedAttempt)
			return false
		}
		e.log.Error("mark chat message failed failed",
			"message_id", messageID, "error", err)
		return false
	}
	return true
}

func (e *Executor) publishFailed(ctx context.Context, messageID, errCode, errMsg string) {
	// SSE wire には公開コード + 汎用文言のみ。生エラーはログに留める。
	e.log.Debug("chat failure detail (not exposed on wire)",
		"message_id", messageID, "error_code", errCode, "error", errMsg)
	if err := e.publisher.Publish(ctx, messageID, infraredis.ChatEvent{
		Type:      infraredis.ChatEventFailed,
		Status:    "failed",
		Error:     publicChatErrorMessage(errCode),
		ErrorCode: errCode,
	}); err != nil {
		e.log.Error("publish chat failed event failed",
			"message_id", messageID, "error", err)
	}
}

func (e *Executor) pushChatFailure(ctx context.Context, msg *infraredis.JobMessage, errCode, errMsg string) {
	// 結果キュー経由で dispatcher → job.Error → SSE に流れ得るため、ここでも
	// 公開コード + 汎用文言に統一する。生エラーはログに留める。
	e.log.Debug("chat failure detail (not exposed on wire)",
		"job_id", msg.JobID, "error_code", errCode, "error", errMsg)
	if err := e.queue.PushResult(ctx, string(job.TypeChatUnderstanding), infraredis.ResultMessage{
		JobID:     msg.JobID,
		Attempt:   msg.Attempt,
		Status:    "failed",
		Error:     publicChatErrorMessage(errCode),
		ErrorCode: errCode,
	}); err != nil {
		e.log.Error("push chat failed result failed",
			"job_id", msg.JobID, "attempt", msg.Attempt, "error", err)
	}
}
