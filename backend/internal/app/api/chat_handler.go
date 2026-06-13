package api

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"github.com/T4ko0522/VODAI/backend/internal/domain/chat"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	usecasechat "github.com/T4ko0522/VODAI/backend/internal/usecase/chat"
)

// chatJobMaxAttempts caps automatic retries for a chat_understanding job.
// Validation failures inside the worker also count an attempt.
const chatJobMaxAttempts = 3

// userMessageMaxLen limits a single user message size. Mirrors the value
// documented in `docs/design/chat-design.md` §10.
const userMessageMaxLen = 4000

// ChatHandler now enqueues chat_understanding jobs instead of running the
// LLM synchronously. The HTTP request returns as soon as DB+Storage writes
// for the user message and pending assistant row are committed, and the
// worker takes over the LLM stream. This is the change that makes the
// UI reload-tolerant: even if the user reloads, the job continues, the
// frontend re-fetches history, and SSE re-attaches to the assistant
// message in flight.
//
// `codegenStore` is retained because the existing
// `GET /jobs/{jobId}/codegen` endpoint still needs it; the chat-driven
// codegen pipeline is unchanged from §13 of the design doc.
type ChatHandler struct {
	conversations *postgres.ConversationRepository
	messages      *postgres.ChatMessageRepository
	jobs          jobStore
	storage       *miniostore.ChatStorage
	codegenStore  *infraredis.CodegenStore
	pubsub        *infraredis.ChatPubSub
	feedback      *usecasechat.FeedbackService
	log           *slog.Logger
}

func NewChatHandler(
	conversations *postgres.ConversationRepository,
	messages *postgres.ChatMessageRepository,
	jobs *postgres.JobRepository,
	storage *miniostore.ChatStorage,
	codegenStore *infraredis.CodegenStore,
	pubsub *infraredis.ChatPubSub,
	feedback *usecasechat.FeedbackService,
	log *slog.Logger,
) *ChatHandler {
	return &ChatHandler{
		conversations: conversations,
		messages:      messages,
		jobs:          jobs,
		storage:       storage,
		codegenStore:  codegenStore,
		pubsub:        pubsub,
		feedback:      feedback,
		log:           log,
	}
}

// Register registers the chat endpoints on the mux.
func (h *ChatHandler) Register(mux *http.ServeMux, authMiddleware func(http.HandlerFunc) http.HandlerFunc) {
	mux.HandleFunc("POST /chat/messages", authMiddleware(h.handleChatMessage))
	mux.HandleFunc("POST /chat/messages/{messageId}/feedback", authMiddleware(h.handleChatMessageFeedback))
	mux.HandleFunc("GET /chat/messages/{messageId}/stream", authMiddleware(h.handleChatMessageStream))
	mux.HandleFunc("GET /jobs/{jobId}/codegen", authMiddleware(h.handleGetCodegenResult))
}

type chatMessageRequest struct {
	UserID         string          `json:"user_id"`
	ProjectID      string          `json:"project_id"`
	ConversationID string          `json:"conversation_id"`
	UserMessage    string          `json:"user_message"`
	Workspace      json.RawMessage `json:"workspace"`
}

type chatMessageResponse struct {
	ConversationID     string `json:"conversation_id"`
	UserMessageID      string `json:"user_message_id"`
	AssistantMessageID string `json:"assistant_message_id"`
	JobID              string `json:"job_id"`
}

type chatFeedbackRequest struct {
	Decision             string   `json:"decision"`
	AppliedPaths         []string `json:"applied_paths"`
	WorkspaceManifestKey string   `json:"workspace_manifest_key"`
}

type chatFeedbackResponse struct {
	Decision       string   `json:"decision"`
	CodeArtifactID string   `json:"code_artifact_id,omitempty"`
	UpdatedKeys    []string `json:"updated_keys"`
}

func (h *ChatHandler) handleChatMessage(w http.ResponseWriter, r *http.Request) {
	var req chatMessageRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
		return
	}

	userID, err := resolveUserID(r, req.UserID)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	projectID := strings.TrimSpace(req.ProjectID)
	conversationID := strings.TrimSpace(req.ConversationID)
	userMessage := strings.TrimSpace(req.UserMessage)

	if projectID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "project_id is required"})
		return
	}
	if conversationID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "conversation_id is required"})
		return
	}
	if userMessage == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_message is required"})
		return
	}
	if userMessageTooLong(userMessage) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_message exceeds maximum length"})
		return
	}

	conv, err := h.conversations.Get(r.Context(), conversationID, userID)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "conversation not found"})
			return
		}
		h.log.Error("get conversation for chat failed", "error", err, "conversation_id", conversationID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to send chat"})
		return
	}
	if conv.ProjectID != projectID {
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "conversation does not belong to project"})
		return
	}

	userMessageID := uuid.NewString()
	assistantMessageID := uuid.NewString()
	userKey := miniostore.ChatMessageKey(userID, projectID, conversationID, userMessageID)

	// Persist the user message body before any DB writes so a Storage
	// failure does not leave a row with NULL content_storage_key.
	if err := h.storage.Save(r.Context(), userKey, miniostore.ChatPayload{Content: userMessage}); err != nil {
		h.log.Error("save user message body failed", "error", err, "conversation_id", conversationID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to persist message"})
		return
	}

	if _, err := h.messages.InsertUserMessage(r.Context(), userMessageID, userID, conversationID, userKey); err != nil {
		h.log.Error("insert user message failed", "error", err, "conversation_id", conversationID)
		// Best-effort cleanup of the orphan Storage object.
		_ = h.storage.Delete(r.Context(), userKey)
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "conversation not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to persist message"})
		return
	}

	if _, err := h.messages.InsertPendingAssistantMessage(r.Context(), assistantMessageID, userID, conversationID); err != nil {
		// The user message is already committed; surface the error and
		// let the frontend retry. The dangling user message is fine —
		// it will appear on the next history fetch.
		h.log.Error("insert pending assistant message failed", "error", err, "conversation_id", conversationID)
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "conversation not found"})
			return
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to schedule reply"})
		return
	}

	jobInput := chat.JobInput{
		UserID:             userID,
		ProjectID:          projectID,
		ConversationID:     conversationID,
		AssistantMessageID: assistantMessageID,
		UserMessage:        userMessage,
		Workspace:          req.Workspace,
	}
	inputJSON, err := json.Marshal(jobInput)
	if err != nil {
		h.log.Error("marshal chat job input failed", "error", err)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to schedule reply"})
		return
	}

	created, err := h.jobs.CreateJob(r.Context(), postgres.CreateJobParams{
		UserID:      userID,
		ProjectID:   projectID,
		Type:        job.TypeChatUnderstanding,
		Status:      job.StatusQueued,
		Priority:    0,
		MaxAttempts: chatJobMaxAttempts,
		Input:       inputJSON,
	})
	if err != nil {
		h.log.Error("enqueue chat_understanding job failed", "error", err, "conversation_id", conversationID)
		// Mark the assistant message failed so the frontend's polling/SSE
		// surfaces the failure instead of waiting indefinitely.
		failMeta, _ := json.Marshal(map[string]any{"error_code": "ERR_ENQUEUE_CHAT", "error": err.Error()})
		// The assistant row was just inserted with attempt=0 and status=pending;
		// scope the failure to that exact generation so a parallel retry that
		// somehow advances the row is not overwritten.
		if _, markErr := h.messages.MarkFailed(r.Context(), assistantMessageID, 0, failMeta); markErr != nil {
			h.log.Error("mark assistant failed after enqueue error failed", "error", markErr, "assistant_message_id", assistantMessageID)
		}
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to schedule reply"})
		return
	}

	h.log.Info("chat enqueued",
		"conversation_id", conversationID,
		"user_message_id", userMessageID,
		"assistant_message_id", assistantMessageID,
		"job_id", created.ID,
	)

	writeJSON(w, http.StatusOK, chatMessageResponse{
		ConversationID:     conversationID,
		UserMessageID:      userMessageID,
		AssistantMessageID: assistantMessageID,
		JobID:              created.ID,
	})
}

func (h *ChatHandler) handleChatMessageFeedback(w http.ResponseWriter, r *http.Request) {
	if h.feedback == nil {
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "feedback service is not configured"})
		return
	}
	messageID := strings.TrimSpace(r.PathValue("messageId"))
	if messageID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "messageId is required"})
		return
	}

	var req chatFeedbackRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
		return
	}
	req.Decision = strings.TrimSpace(req.Decision)
	if !usecasechat.IsValidFeedbackDecision(req.Decision) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid decision"})
		return
	}

	userID, err := resolveUserID(r, "")
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}

	result, err := h.feedback.ApplyFeedback(r.Context(), usecasechat.FeedbackInput{
		MessageID:            messageID,
		UserID:               userID,
		Decision:             req.Decision,
		AppliedPaths:         req.AppliedPaths,
		WorkspaceManifestKey: strings.TrimSpace(req.WorkspaceManifestKey),
	})
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "message not found"})
			return
		}
		if errors.Is(err, usecasechat.ErrInvalidFeedbackDecision) ||
			errors.Is(err, usecasechat.ErrFeedbackNotCodeRequest) {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
			return
		}
		h.log.Error("apply chat feedback failed", "error", err, "message_id", messageID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to apply feedback"})
		return
	}

	writeJSON(w, http.StatusOK, chatFeedbackResponse{
		Decision:       result.Decision,
		CodeArtifactID: result.CodeArtifactID,
		UpdatedKeys:    result.UpdatedKeys,
	})
}

func userMessageTooLong(message string) bool {
	return utf8.RuneCountInString(message) > userMessageMaxLen
}

// handleGetCodegenResult returns the validated code LLM output for a
// finished codegen job. Behavior unchanged by the chat async refactor —
// codegen is still triggered from the worker side when the conversation
// understanding LLM classifies a message as code_request.
//
// Status code policy:
//   - 200: result available, body is the JobOutput JSON
//   - 404 with code=job_not_found: no such job
//   - 409 with code=wrong_type: job exists but is not a codegen job
//   - 425 with code=not_ready: job not yet done (queued/running/uploading)
//   - 410 with code=result_expired: job done but TTL expired in Redis
//   - 422 with code=job_failed: job ended in failed/dlq/cancelled
func (h *ChatHandler) handleGetCodegenResult(w http.ResponseWriter, r *http.Request) {
	jobID := strings.TrimSpace(r.PathValue("jobId"))
	if jobID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "jobId is required"})
		return
	}

	found, err := h.jobs.GetJob(r.Context(), jobID)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{
				"error": "job not found",
				"code":  "job_not_found",
			})
			return
		}
		h.log.Error("get codegen job failed", "error", err, "job_id", jobID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to get job"})
		return
	}
	if !canAccessJob(r, found.UserID) {
		writeJSON(w, http.StatusNotFound, map[string]any{
			"error": "job not found",
			"code":  "job_not_found",
		})
		return
	}

	if found.Type != job.TypeCodegen {
		writeJSON(w, http.StatusConflict, map[string]any{
			"error": "job is not a codegen job",
			"code":  "wrong_type",
		})
		return
	}

	switch found.Status {
	case job.StatusDone:
		// fall through to fetch result
	case job.StatusFailed, job.StatusDLQ, job.StatusCancelled:
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":  "codegen job ended in a non-success state",
			"code":   "job_failed",
			"status": string(found.Status),
		})
		return
	default:
		writeJSON(w, http.StatusTooEarly, map[string]any{
			"error":  "codegen job is not ready yet",
			"code":   "not_ready",
			"status": string(found.Status),
		})
		return
	}

	payload, err := h.codegenStore.Get(r.Context(), jobID)
	if err != nil {
		if errors.Is(err, infraredis.ErrCodegenResultNotFound) {
			writeJSON(w, http.StatusGone, map[string]any{
				"error": "codegen result expired",
				"code":  "result_expired",
			})
			return
		}
		h.log.Error("get codegen result failed", "error", err, "job_id", jobID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to get result"})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(payload)
}
