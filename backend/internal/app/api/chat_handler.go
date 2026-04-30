package api

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/domain/llm"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/chat"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/codegen"
)

// codegenJobMaxAttempts caps automatic retries for the codegen worker.
// Validation failures inside the worker also count an attempt.
const codegenJobMaxAttempts = 3

// ChatHandler runs the synchronous chat understanding LLM and, when the
// response classifies the user message as a code_request, persists a
// queued codegen job whose ID is returned to the frontend for polling.
//
// The codegen job is picked up by the Go worker dispatcher (DB → Redis)
// and consumed by the codegen executor goroutine in the same worker
// process. Pushing to Redis is the dispatcher's job, not the API's.
type ChatHandler struct {
	svc          *chat.Service
	jobs         *postgres.JobRepository
	codegenStore *infraredis.CodegenStore
	log          *slog.Logger
}

// NewChatHandler wires the handler with the dependencies it needs both for
// the synchronous chat step and for codegen job creation/result lookup.
func NewChatHandler(
	svc *chat.Service,
	jobs *postgres.JobRepository,
	codegenStore *infraredis.CodegenStore,
	log *slog.Logger,
) *ChatHandler {
	return &ChatHandler{svc: svc, jobs: jobs, codegenStore: codegenStore, log: log}
}

// Register registers the chat endpoint on the mux.
func (h *ChatHandler) Register(mux *http.ServeMux, auth func(http.HandlerFunc) http.HandlerFunc) {
	mux.HandleFunc("POST /chat/messages", auth(h.handleChatMessage))
	mux.HandleFunc("GET /jobs/{jobId}/codegen", auth(h.handleGetCodegenResult))
}

func (h *ChatHandler) handleChatMessage(w http.ResponseWriter, r *http.Request) {
	var req llm.ChatRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
		return
	}

	req.UserID = strings.TrimSpace(req.UserID)
	req.ProjectID = strings.TrimSpace(req.ProjectID)
	req.UserMessage = strings.TrimSpace(req.UserMessage)

	if req.UserID == "" || req.ProjectID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_id and project_id are required"})
		return
	}
	if req.UserMessage == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_message is required"})
		return
	}
	if len(req.UserMessage) > 4000 {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_message exceeds 4000 characters"})
		return
	}

	result, err := h.svc.Run(r.Context(), req)
	if err != nil {
		h.log.Error("chat pipeline failed",
			"error", err,
			"user_id", req.UserID,
			"project_id", req.ProjectID,
		)
		writeJSON(w, http.StatusInternalServerError, map[string]any{
			"error": "chat pipeline failed",
		})
		return
	}

	resp := map[string]any{
		"response_type": result.Chat.ResponseType,
		"content":       result.Chat.Content,
	}
	if result.Chat.Requirements != nil {
		resp["requirements"] = result.Chat.Requirements
	}

	if result.Chat.ResponseType == llm.ResponseTypeCodeRequest && result.Chat.Requirements != nil {
		jobID, err := h.enqueueCodegenJob(r, req, result.Chat)
		if err != nil {
			h.log.Error("enqueue codegen job failed",
				"error", err,
				"user_id", req.UserID,
				"project_id", req.ProjectID,
			)
			writeJSON(w, http.StatusInternalServerError, map[string]any{
				"error": "failed to enqueue codegen job",
			})
			return
		}
		resp["codegen_job_id"] = jobID
	}

	writeJSON(w, http.StatusOK, resp)
}

// enqueueCodegenJob persists the codegen input as a queued render_jobs row.
// The Go worker dispatcher will subsequently claim the row, push it to the
// Redis job queue, and the codegen executor goroutine will consume it.
func (h *ChatHandler) enqueueCodegenJob(
	r *http.Request,
	req llm.ChatRequest,
	chatResp *llm.ChatResponse,
) (string, error) {
	input := codegen.JobInput{
		UserID:        req.UserID,
		ProjectID:     req.ProjectID,
		Workspace:     req.Workspace,
		Requirements:  *chatResp.Requirements,
		RelevantFiles: chatResp.RelevantFiles,
	}
	inputJSON, err := json.Marshal(input)
	if err != nil {
		return "", err
	}

	created, err := h.jobs.CreateJob(r.Context(), postgres.CreateJobParams{
		UserID:      req.UserID,
		ProjectID:   req.ProjectID,
		Type:        job.TypeCodegen,
		Status:      job.StatusQueued,
		Priority:    0,
		MaxAttempts: codegenJobMaxAttempts,
		Input:       inputJSON,
	})
	if err != nil {
		return "", err
	}

	h.log.Info("codegen job enqueued",
		"job_id", created.ID,
		"user_id", req.UserID,
		"project_id", req.ProjectID,
	)
	return created.ID, nil
}

// handleGetCodegenResult returns the validated code LLM output for a
// finished codegen job. The frontend polls this after seeing the job
// reach status=done via GET /jobs/{jobId}.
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
