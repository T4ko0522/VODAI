// Package api provides HTTP handlers for backend job control endpoints.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
)

type Server struct {
	log           *slog.Logger
	jobs          *postgres.JobRepository
	allowedTokens map[string]struct{}
}

func NewServer(log *slog.Logger, jobs *postgres.JobRepository, tokens []string) *Server {
	allowedTokens := make(map[string]struct{}, len(tokens))
	for _, t := range tokens {
		allowedTokens[t] = struct{}{}
	}
	return &Server{
		log:           log,
		jobs:          jobs,
		allowedTokens: allowedTokens,
	}
}

func (s *Server) Register(mux *http.ServeMux) {
	mux.HandleFunc("POST /jobs/render", s.WithAuth(s.handleCreateJob(job.TypeRender)))
	mux.HandleFunc("POST /jobs/analyze", s.WithAuth(s.handleCreateJob(job.TypeAnalyze)))
	mux.HandleFunc("POST /jobs/plan", s.WithAuth(s.handleCreateJob(job.TypePlan)))
	mux.HandleFunc("POST /jobs/codegen", s.WithAuth(s.handleCreateJob(job.TypeCodegen)))
	mux.HandleFunc("GET /jobs/{jobId}", s.WithAuth(s.handleGetJob))
	mux.HandleFunc("POST /jobs/{jobId}/cancel", s.WithAuth(s.handleCancelJob))
	mux.HandleFunc("POST /jobs/{jobId}/retry", s.WithAuth(s.handleRetryJob))
}

type createJobRequest struct {
	UserID      string          `json:"user_id"`
	ProjectID   string          `json:"project_id"`
	Priority    int             `json:"priority"`
	MaxAttempts int             `json:"max_attempts"`
	Input       json.RawMessage `json:"input"`
}

type retryJobRequest struct {
	ErrorCode    *string `json:"error_code"`
	ErrorMessage *string `json:"error"`
}

func (s *Server) handleCreateJob(jobType job.Type) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req createJobRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
			return
		}
		req.UserID = strings.TrimSpace(req.UserID)
		req.ProjectID = strings.TrimSpace(req.ProjectID)
		if req.UserID == "" || req.ProjectID == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "user_id and project_id are required"})
			return
		}
		if len(req.Input) == 0 {
			req.Input = json.RawMessage(`{}`)
		}
		if req.MaxAttempts <= 0 {
			req.MaxAttempts = 3
		}

		created, err := s.jobs.CreateJob(r.Context(), postgres.CreateJobParams{
			UserID:      req.UserID,
			ProjectID:   req.ProjectID,
			Type:        jobType,
			Status:      job.StatusQueued,
			Priority:    req.Priority,
			MaxAttempts: req.MaxAttempts,
			Input:       req.Input,
			NextRunAt:   time.Now().UTC(),
		})
		if err != nil {
			s.log.Error("create job failed", "error", err, "type", jobType)
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to create job"})
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{"job": created})
	}
}

func (s *Server) handleGetJob(w http.ResponseWriter, r *http.Request) {
	jobID := strings.TrimSpace(r.PathValue("jobId"))
	if jobID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "jobId is required"})
		return
	}

	found, err := s.jobs.GetJob(r.Context(), jobID)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "job not found"})
			return
		}
		s.log.Error("get job failed", "error", err, "job_id", jobID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to get job"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"job": found})
}

func (s *Server) handleCancelJob(w http.ResponseWriter, r *http.Request) {
	jobID := strings.TrimSpace(r.PathValue("jobId"))
	if jobID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "jobId is required"})
		return
	}

	cancelled, err := s.jobs.CancelJob(r.Context(), jobID)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "cancel target not found or not cancellable"})
			return
		}
		s.log.Error("cancel job failed", "error", err, "job_id", jobID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to cancel job"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"job": cancelled})
}

func (s *Server) handleRetryJob(w http.ResponseWriter, r *http.Request) {
	jobID := strings.TrimSpace(r.PathValue("jobId"))
	if jobID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "jobId is required"})
		return
	}

	var req retryJobRequest
	if r.Body != nil {
		_ = json.NewDecoder(r.Body).Decode(&req)
	}
	if req.ErrorCode != nil {
		trimmed := strings.TrimSpace(*req.ErrorCode)
		req.ErrorCode = &trimmed
	}
	if req.ErrorMessage != nil {
		trimmed := strings.TrimSpace(*req.ErrorMessage)
		req.ErrorMessage = &trimmed
	}

	retried, err := s.jobs.RetryJob(r.Context(), jobID, time.Now().UTC(), req.ErrorCode, req.ErrorMessage)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "retry target not found"})
			return
		}
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"job": retried.Job, "next_run_at": retried.NextRunAt})
}

// WithAuth wraps a handler with service token authentication.
func (s *Server) WithAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := bearerToken(r.Header.Get("Authorization"))
		if token == "" {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "missing bearer token"})
			return
		}
		if _, ok := s.allowedTokens[token]; !ok {
			s.log.Warn("service auth failed", "path", r.URL.Path)
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "invalid token"})
			return
		}
		next(w, r)
	}
}

func bearerToken(authorization string) string {
	parts := strings.SplitN(strings.TrimSpace(authorization), " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return ""
	}
	return strings.TrimSpace(parts[1])
}

func writeJSON(w http.ResponseWriter, status int, body map[string]any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func ReadyHandler(isShuttingDown func() bool, ping func(context.Context) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if isShuttingDown() {
			writeJSON(w, http.StatusServiceUnavailable, map[string]any{"status": "shutting_down"})
			return
		}
		if err := ping(r.Context()); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]any{"status": "db_unavailable"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
	}
}
