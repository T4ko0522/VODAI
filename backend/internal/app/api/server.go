// Package api provides HTTP handlers for backend job control endpoints.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/domain/audit"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

// authFailureRecorder is the seam used to count authentication failures as a
// Prometheus metric. *metrics.Metrics satisfies it; a nil recorder disables
// the counter (e.g. in unit tests not exercising metrics).
type authFailureRecorder interface {
	IncAuthFailure(reason string)
}

// auditRecorder is the seam WithAuth-protected mutating handlers use to emit
// audit_logs entries (best-effort). *metering.AuditWriter satisfies it; nil
// disables auditing.
type auditRecorder interface {
	Record(ctx context.Context, entry audit.Log)
}

type Server struct {
	log           *slog.Logger
	jobs          jobStore
	allowedTokens map[string]struct{}
	jwtVerifier   *auth.SupabaseVerifier
	metrics       authFailureRecorder
	audit         auditRecorder
}

type jobStore interface {
	CreateJob(context.Context, postgres.CreateJobParams) (job.Job, error)
	GetJob(context.Context, string) (job.Job, error)
	CancelJob(ctx context.Context, id string, ownerID *string) (job.Job, error)
	RetryJob(
		ctx context.Context,
		id string,
		now time.Time,
		errorCode *string,
		errorMessage *string,
		ownerID *string,
	) (postgres.RetryJobResult, error)
}

// NewServer constructs the API server.
//
// jwtVerifier may be nil when SUPABASE_JWT_SECRET is not configured; in that
// case only service-token authentication is accepted. When non-nil, the
// middleware additionally accepts Supabase end-user JWTs (HS256, aud=authenticated).
func NewServer(
	log *slog.Logger,
	jobs *postgres.JobRepository,
	tokens []string,
	jwtVerifier *auth.SupabaseVerifier,
) *Server {
	allowedTokens := make(map[string]struct{}, len(tokens))
	for _, t := range tokens {
		allowedTokens[t] = struct{}{}
	}
	return &Server{
		log:           log,
		jobs:          jobs,
		allowedTokens: allowedTokens,
		jwtVerifier:   jwtVerifier,
	}
}

// WithMetrics installs the auth-failure metric recorder. Returns the server
// for chaining at wiring time.
func (s *Server) WithMetrics(rec authFailureRecorder) *Server {
	s.metrics = rec
	return s
}

// WithAudit installs the audit-log writer used by mutating job endpoints
// (cancel / retry). Returns the server for chaining at wiring time.
func (s *Server) WithAudit(rec auditRecorder) *Server {
	s.audit = rec
	return s
}

func (s *Server) recordAuthFailure(reason string) {
	if s.metrics != nil {
		s.metrics.IncAuthFailure(reason)
	}
}

// recordAudit emits a best-effort user-actor audit_logs entry for a job
// mutation. No-op when no audit writer is wired. The diff carries only
// non-sensitive identifiers.
func (s *Server) recordAudit(ctx context.Context, userID, action, jobID string, diff map[string]any) {
	if s.audit == nil {
		return
	}
	raw, _ := json.Marshal(diff)
	s.audit.Record(ctx, audit.Log{
		UserID:      userID,
		Actor:       audit.ActorUser,
		Action:      action,
		EntityTable: "render_jobs",
		EntityID:    jobID,
		Diff:        raw,
	})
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
	ProjectID   string          `json:"project_id"`
	Priority    int             `json:"priority"`
	MaxAttempts int             `json:"max_attempts"`
	Input       json.RawMessage `json:"input"`
}

type retryJobRequest struct {
	ErrorCode    *string `json:"error_code"`
	ErrorMessage *string `json:"error"`
}

const proxiedUserIDHeader = "X-Vodai-User-Id"

func (s *Server) handleCreateJob(jobType job.Type) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req createJobRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
			return
		}
		req.ProjectID = strings.TrimSpace(req.ProjectID)
		userID, err := resolveUserID(r)
		if err != nil {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": err.Error()})
			return
		}
		if req.ProjectID == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "project_id is required"})
			return
		}
		if len(req.Input) == 0 {
			req.Input = json.RawMessage(`{}`)
		}
		if err := validateJobInput(jobType, req.Input); err != nil {
			var inputErr *jobInputError
			if errors.As(err, &inputErr) {
				s.log.Warn("invalid job input", "error", err, "type", jobType, "user_id", userID)
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"error":      inputErr.Message,
					"error_code": inputErr.Code,
				})
				return
			}
			// Defensive: validateJobInput only returns *jobInputError, but
			// guard against future changes leaking an unexpected error type.
			s.log.Error("job input validation error", "error", err, "type", jobType)
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid input"})
			return
		}
		if req.MaxAttempts <= 0 {
			req.MaxAttempts = 3
		}

		created, err := s.jobs.CreateJob(r.Context(), postgres.CreateJobParams{
			UserID:      userID,
			ProjectID:   req.ProjectID,
			Type:        jobType,
			Status:      job.StatusQueued,
			Priority:    req.Priority,
			MaxAttempts: req.MaxAttempts,
			Input:       req.Input,
		})
		if err != nil {
			logger.FromContext(r.Context()).Error("create job failed", "error", err, "type", jobType)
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
		logger.FromContext(r.Context()).Error("get job failed", "error", err, "job_id", jobID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to get job"})
		return
	}
	if !canAccessJob(r, found.UserID) {
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "job not found"})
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

	ownerID, ok := jobOwnerFilter(r)
	if !ok {
		// Mutating endpoint reached without an end-user context (service
		// token only). Logged so misconfigured clients are observable.
		logger.FromContext(r.Context()).Warn("cancel rejected: missing user context", "job_id", jobID)
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "cancel target not found or not cancellable"})
		return
	}
	cancelled, err := s.jobs.CancelJob(r.Context(), jobID, ownerID)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			// ErrNotFound from the atomic UPDATE collapses three cases:
			// row missing, owner mismatch, or status not in queued|running.
			// Logged at Warn for audit; the response stays 404 so the
			// caller cannot distinguish which case applied.
			logger.FromContext(r.Context()).Warn("cancel target not found or not cancellable", "job_id", jobID, "user_id", *ownerID)
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "cancel target not found or not cancellable"})
			return
		}
		logger.FromContext(r.Context()).Error("cancel job failed", "error", err, "job_id", jobID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to cancel job"})
		return
	}
	s.recordAudit(r.Context(), *ownerID, "job.cancel", jobID, map[string]any{
		"status": string(cancelled.Status),
	})
	writeJSON(w, http.StatusOK, map[string]any{"job": cancelled})
}

func (s *Server) handleRetryJob(w http.ResponseWriter, r *http.Request) {
	jobID := strings.TrimSpace(r.PathValue("jobId"))
	if jobID == "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "jobId is required"})
		return
	}

	// retry リクエストの body は完全オプショナル (空 body も許容) のため、
	// EOF (空 body) は通常ケースとして無視する。
	// それ以外の不正 JSON は 400 で弾いて、silent な ignore を避ける。
	var req retryJobRequest
	if r.Body != nil {
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil && !errors.Is(err, io.EOF) {
			writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
			return
		}
	}
	if req.ErrorCode != nil {
		trimmed := strings.TrimSpace(*req.ErrorCode)
		req.ErrorCode = &trimmed
	}
	if req.ErrorMessage != nil {
		trimmed := strings.TrimSpace(*req.ErrorMessage)
		req.ErrorMessage = &trimmed
	}

	ownerID, ok := jobOwnerFilter(r)
	if !ok {
		// Mutating endpoint reached without an end-user context (service
		// token only). Logged so misconfigured clients are observable.
		logger.FromContext(r.Context()).Warn("retry rejected: missing user context", "job_id", jobID)
		writeJSON(w, http.StatusNotFound, map[string]any{"error": "retry target not found"})
		return
	}
	retried, err := s.jobs.RetryJob(
		r.Context(),
		jobID,
		time.Now().UTC(),
		req.ErrorCode,
		req.ErrorMessage,
		ownerID,
	)
	if err != nil {
		if errors.Is(err, postgres.ErrNotFound) {
			// Three cases collapse here: row missing, owner mismatch, or
			// the row was concurrently updated. Logged for audit; status
			// stays 404 so the caller cannot distinguish which case applied.
			logger.FromContext(r.Context()).Warn("retry target not found", "job_id", jobID, "user_id", *ownerID)
			writeJSON(w, http.StatusNotFound, map[string]any{"error": "retry target not found"})
			return
		}
		// Sentinel-classified business errors get a fixed code so the
		// internal status/attempt detail wrapped via fmt.Errorf is logged
		// only — never leaked to the HTTP response.
		if errors.Is(err, postgres.ErrJobNotRetryable) {
			logger.FromContext(r.Context()).Warn("retry not allowed in current status", "error", err, "job_id", jobID, "user_id", *ownerID)
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"error":      "retry not allowed in current status",
				"error_code": "ERR_JOB_RETRY_NOT_ALLOWED",
			})
			return
		}
		if errors.Is(err, postgres.ErrRetryLimitExceeded) {
			logger.FromContext(r.Context()).Warn("retry limit exceeded", "error", err, "job_id", jobID, "user_id", *ownerID)
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"error":      "retry limit exceeded",
				"error_code": "ERR_JOB_RETRY_LIMIT_EXCEEDED",
			})
			return
		}
		logger.FromContext(r.Context()).Error("retry job failed", "error", err, "job_id", jobID)
		writeJSON(w, http.StatusInternalServerError, map[string]any{"error": "failed to retry job"})
		return
	}
	s.recordAudit(r.Context(), *ownerID, "job.retry", jobID, map[string]any{
		"status":      string(retried.Job.Status),
		"next_run_at": retried.NextRunAt,
	})
	writeJSON(w, http.StatusOK, map[string]any{"job": retried.Job, "next_run_at": retried.NextRunAt})
}

// canAccessJob is for read paths where a single SELECT already returned
// the owner; cancel/retry must use jobOwnerFilter to avoid TOCTOU.
//
// A request without a user context (service-token-only, no X-Vodai-User-Id)
// is denied: otherwise a leaked service token could read any user's job.
// The trusted Next.js proxy always forwards the end-user via X-Vodai-User-Id,
// so legitimate reads always carry a user context.
func canAccessJob(r *http.Request, ownerID string) bool {
	userID, ok := auth.UserIDFromContext(r.Context())
	return ok && ownerID == userID
}

// jobOwnerFilter returns the user_id to fold into the cancel/retry UPDATE
// WHERE clause. Mutating endpoints must reject service-token-only traffic
// (no X-Vodai-User-Id proxy header) — callers MUST treat ok=false as 404.
//
// The trusted Next.js proxy populates the user context via X-Vodai-User-Id
// in WithAuth, so legitimate end-user mutations always have ok=true. The
// repository keeps the *string=nil branch for non-HTTP callers (e.g. worker
// reconciliation) but no HTTP handler should reach the repo with nil owner.
func jobOwnerFilter(r *http.Request) (*string, bool) {
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		return nil, false
	}
	return &userID, true
}

// WithAuth wraps a handler with two-stage authentication:
//
//  1. Bearer matches an allowed service token → request proceeds with a
//     service-token marker and no user_id attached unless the trusted Next.js
//     proxy sends X-Vodai-User-Id.
//  2. Otherwise, if a Supabase JWT verifier is configured, the bearer is
//     parsed as a Supabase end-user JWT (HS256, aud=authenticated). On
//     success, the user_id (sub claim) is stored on the request context
//     and downstream handlers may read it via auth.UserIDFromContext.
//
// Any other case responds 401. JWT failures are logged at warn level
// without including the token.
func (s *Server) WithAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := bearerToken(r.Header.Get("Authorization"))
		if token == "" {
			s.recordAuthFailure("missing_token")
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "missing bearer token"})
			return
		}
		if _, ok := s.allowedTokens[token]; ok {
			ctx := auth.WithServiceToken(r.Context())
			if userID := strings.TrimSpace(r.Header.Get(proxiedUserIDHeader)); userID != "" {
				ctx = auth.WithUserID(ctx, userID)
				ctx = bindUserLogging(ctx, userID)
			}
			r = r.WithContext(ctx)
			next(w, r)
			return
		}
		if s.jwtVerifier != nil {
			claims, err := s.jwtVerifier.Verify(r.Context(), token)
			if err == nil {
				ctx := auth.WithUserID(r.Context(), claims.Subject)
				ctx = bindUserLogging(ctx, claims.Subject)
				next(w, r.WithContext(ctx))
				return
			}
			s.recordAuthFailure("invalid_token")
			logger.FromContext(r.Context()).Warn("supabase jwt verify failed", "path", r.URL.Path, "error", err)
			writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "invalid token"})
			return
		}
		s.recordAuthFailure("invalid_token")
		logger.FromContext(r.Context()).Warn("auth failed", "path", r.URL.Path)
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "invalid token"})
	}
}

func bearerToken(authorization string) string {
	parts := strings.SplitN(strings.TrimSpace(authorization), " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return ""
	}
	return strings.TrimSpace(parts[1])
}

func writeJSON(w http.ResponseWriter, status int, body any) {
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
