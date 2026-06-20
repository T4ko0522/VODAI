package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/infra/db/postgres"
)

// Mirrors the real UPDATE: owner-mismatch maps to ErrNotFound so handler
// behavior is verified against the same outcome as the SQL constraint.
type fakeJobStore struct {
	jobs          map[string]job.Job
	createParams  *postgres.CreateJobParams
	cancelCalls   int
	cancelOwnerID *string
	retryCalls    int
	retryOwnerID  *string
	retryErr      error
}

func (f *fakeJobStore) CreateJob(_ context.Context, p postgres.CreateJobParams) (job.Job, error) {
	f.createParams = &p
	return job.Job{
		ID:          "created-job",
		UserID:      p.UserID,
		ProjectID:   p.ProjectID,
		Type:        p.Type,
		Status:      p.Status,
		Priority:    p.Priority,
		MaxAttempts: p.MaxAttempts,
		Input:       p.Input,
	}, nil
}

func (f *fakeJobStore) GetJob(_ context.Context, id string) (job.Job, error) {
	found, ok := f.jobs[id]
	if !ok {
		return job.Job{}, postgres.ErrNotFound
	}
	return found, nil
}

func (f *fakeJobStore) CancelJob(_ context.Context, id string, ownerID *string) (job.Job, error) {
	f.cancelCalls++
	f.cancelOwnerID = ownerID
	found, ok := f.jobs[id]
	if !ok {
		return job.Job{}, postgres.ErrNotFound
	}
	if ownerID != nil && found.UserID != *ownerID {
		return job.Job{}, postgres.ErrNotFound
	}
	found.Status = job.StatusCancelRequested
	return found, nil
}

func (f *fakeJobStore) RetryJob(
	_ context.Context,
	id string,
	now time.Time,
	_ *string,
	_ *string,
	ownerID *string,
) (postgres.RetryJobResult, error) {
	f.retryCalls++
	f.retryOwnerID = ownerID
	if f.retryErr != nil {
		return postgres.RetryJobResult{}, f.retryErr
	}
	found, ok := f.jobs[id]
	if !ok {
		return postgres.RetryJobResult{}, postgres.ErrNotFound
	}
	if ownerID != nil && found.UserID != *ownerID {
		return postgres.RetryJobResult{}, postgres.ErrNotFound
	}
	found.Status = job.StatusQueued
	return postgres.RetryJobResult{Job: found, NextRunAt: now}, nil
}

func newJobAuthzTestServer(store jobStore) *Server {
	return &Server{
		log:  slog.New(slog.NewTextHandler(io.Discard, nil)),
		jobs: store,
	}
}

func requestWithUser(method string, path string, userID string) *http.Request {
	req := httptest.NewRequest(method, path, nil)
	req = req.WithContext(auth.WithUserID(req.Context(), userID))
	return req
}

func TestCreateJob_UsesAuthenticatedUserID(t *testing.T) {
	store := &fakeJobStore{}
	server := newJobAuthzTestServer(store)
	req := httptest.NewRequest(
		http.MethodPost,
		"/jobs/render",
		strings.NewReader(`{"user_id":"other-user","project_id":"proj-1","input":{"artifact_manifest_key":"manifests/a.json","composition_id":"Main"}}`),
	)
	req = req.WithContext(auth.WithUserID(req.Context(), "auth-user"))
	rec := httptest.NewRecorder()

	server.handleCreateJob(job.TypeRender)(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.createParams == nil {
		t.Fatal("expected CreateJob to be called")
	}
	if store.createParams.UserID != "auth-user" {
		t.Fatalf("expected authenticated user_id, got %q", store.createParams.UserID)
	}
}

func TestGetJob_HidesOtherUsersJobForAuthenticatedUser(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusQueued},
		},
	}
	server := newJobAuthzTestServer(store)
	req := requestWithUser(http.MethodGet, "/jobs/job-1", "other-user")
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleGetJob(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d body=%s", rec.Code, rec.Body.String())
	}
}

func TestGetJob_RejectsServiceTokenRequestWithoutUserContext(t *testing.T) {
	// IDOR 防止: user context が無い (service-token-only, X-Vodai-User-Id 無し)
	// リクエストは job を読めてはならない。漏洩した service token で任意ユーザーの
	// job を読まれるのを防ぐ。信頼済み Next proxy は常に X-Vodai-User-Id を付ける。
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusQueued},
		},
	}
	server := newJobAuthzTestServer(store)
	req := httptest.NewRequest(http.MethodGet, "/jobs/job-1", nil)
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleGetJob(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d body=%s", rec.Code, rec.Body.String())
	}
}

func TestCancelJob_DoesNotUpdateOtherUsersJobForAuthenticatedUser(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusQueued},
		},
	}
	server := newJobAuthzTestServer(store)
	req := requestWithUser(http.MethodPost, "/jobs/job-1/cancel", "other-user")
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleCancelJob(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.cancelCalls != 1 {
		t.Fatalf("expected exactly one CancelJob call (atomic owner check), got %d", store.cancelCalls)
	}
	if store.cancelOwnerID == nil || *store.cancelOwnerID != "other-user" {
		t.Fatalf("expected CancelJob to receive owner filter %q, got %v", "other-user", store.cancelOwnerID)
	}
}

func TestCancelJob_AllowsOwnerRequest(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusQueued},
		},
	}
	server := newJobAuthzTestServer(store)
	req := requestWithUser(http.MethodPost, "/jobs/job-1/cancel", "owner-user")
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleCancelJob(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.cancelOwnerID == nil || *store.cancelOwnerID != "owner-user" {
		t.Fatalf("expected CancelJob to receive owner filter %q, got %v", "owner-user", store.cancelOwnerID)
	}
}

func TestCancelJob_RejectsServiceTokenWithoutUserContext(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusQueued},
		},
	}
	server := newJobAuthzTestServer(store)
	req := httptest.NewRequest(http.MethodPost, "/jobs/job-1/cancel", nil)
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleCancelJob(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.cancelCalls != 0 {
		t.Fatalf("expected CancelJob not to be called without user context, got %d calls", store.cancelCalls)
	}
}

func TestRetryJob_DoesNotUpdateOtherUsersJobForAuthenticatedUser(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusFailed},
		},
	}
	server := newJobAuthzTestServer(store)
	req := requestWithUser(http.MethodPost, "/jobs/job-1/retry", "other-user")
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleRetryJob(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.retryCalls != 1 {
		t.Fatalf("expected exactly one RetryJob call (atomic owner check), got %d", store.retryCalls)
	}
	if store.retryOwnerID == nil || *store.retryOwnerID != "other-user" {
		t.Fatalf("expected RetryJob to receive owner filter %q, got %v", "other-user", store.retryOwnerID)
	}
}

func TestRetryJob_AllowsOwnerRequest(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusFailed},
		},
	}
	server := newJobAuthzTestServer(store)
	req := requestWithUser(http.MethodPost, "/jobs/job-1/retry", "owner-user")
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleRetryJob(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.retryOwnerID == nil || *store.retryOwnerID != "owner-user" {
		t.Fatalf("expected RetryJob to receive owner filter %q, got %v", "owner-user", store.retryOwnerID)
	}
}

func TestRetryJob_RejectsServiceTokenWithoutUserContext(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusFailed},
		},
	}
	server := newJobAuthzTestServer(store)
	req := httptest.NewRequest(http.MethodPost, "/jobs/job-1/retry", nil)
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleRetryJob(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.retryCalls != 0 {
		t.Fatalf("expected RetryJob not to be called without user context, got %d calls", store.retryCalls)
	}
}

func TestRetryJob_BusinessErrorReturnsBadRequest(t *testing.T) {
	tests := []struct {
		name        string
		err         error
		wantCode    string
		leakSubstrs []string // internal detail strings that must NOT appear in body
	}{
		{
			name:        "not retryable",
			err:         fmt.Errorf("%w from status=running", postgres.ErrJobNotRetryable),
			wantCode:    "ERR_JOB_RETRY_NOT_ALLOWED",
			leakSubstrs: []string{"status=running"},
		},
		{
			name:        "retry limit",
			err:         fmt.Errorf("%w: attempt=4 max_attempts=3", postgres.ErrRetryLimitExceeded),
			wantCode:    "ERR_JOB_RETRY_LIMIT_EXCEEDED",
			leakSubstrs: []string{"attempt=4", "max_attempts=3"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			store := &fakeJobStore{
				jobs:     map[string]job.Job{},
				retryErr: tt.err,
			}
			server := newJobAuthzTestServer(store)
			req := requestWithUser(http.MethodPost, "/jobs/job-1/retry", "owner-user")
			req.SetPathValue("jobId", "job-1")
			rec := httptest.NewRecorder()

			server.handleRetryJob(rec, req)

			if rec.Code != http.StatusBadRequest {
				t.Fatalf("expected 400, got %d body=%s", rec.Code, rec.Body.String())
			}
			body := decodeJSONBody(t, rec.Body.Bytes())
			if got := body["error_code"]; got != tt.wantCode {
				t.Errorf("error_code: got %v, want %s", got, tt.wantCode)
			}
			for _, leak := range tt.leakSubstrs {
				if strings.Contains(rec.Body.String(), leak) {
					t.Errorf("internal detail %q must not leak into response: %s", leak, rec.Body.String())
				}
			}
		})
	}
}

func decodeJSONBody(t *testing.T, raw []byte) map[string]any {
	t.Helper()
	var body map[string]any
	if err := json.Unmarshal(raw, &body); err != nil {
		t.Fatalf("decode response: %v (raw=%s)", err, string(raw))
	}
	return body
}

func TestRetryJob_InternalErrorReturnsInternalServerError(t *testing.T) {
	store := &fakeJobStore{
		jobs:     map[string]job.Job{},
		retryErr: errors.New("get job: database unavailable"),
	}
	server := newJobAuthzTestServer(store)
	req := requestWithUser(http.MethodPost, "/jobs/job-1/retry", "owner-user")
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleRetryJob(rec, req)

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d body=%s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "database unavailable") {
		t.Fatalf("expected internal error details to be hidden, got body=%s", rec.Body.String())
	}
}

func TestGetCodegenResult_HidesOtherUsersJobForAuthenticatedUser(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Type: job.TypeCodegen, Status: job.StatusDone},
		},
	}
	handler := &ChatHandler{
		jobs: store,
		log:  slog.New(slog.NewTextHandler(io.Discard, nil)),
	}
	req := requestWithUser(http.MethodGet, "/jobs/job-1/codegen", "other-user")
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	handler.handleGetCodegenResult(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404, got %d body=%s", rec.Code, rec.Body.String())
	}
}
