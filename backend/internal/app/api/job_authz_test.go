package api

import (
	"context"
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

type fakeJobStore struct {
	jobs         map[string]job.Job
	createParams *postgres.CreateJobParams
	cancelCalled bool
	retryCalled  bool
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

func (f *fakeJobStore) CancelJob(_ context.Context, id string) (job.Job, error) {
	f.cancelCalled = true
	found, err := f.GetJob(context.Background(), id)
	if err != nil {
		return job.Job{}, err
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
) (postgres.RetryJobResult, error) {
	f.retryCalled = true
	found, err := f.GetJob(context.Background(), id)
	if err != nil {
		return postgres.RetryJobResult{}, err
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
		strings.NewReader(`{"user_id":"other-user","project_id":"proj-1","input":{"k":"v"}}`),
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

func TestGetJob_AllowsServiceTokenRequestWithoutUserContext(t *testing.T) {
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

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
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
	if store.cancelCalled {
		t.Fatal("CancelJob should not be called for a non-owner")
	}
}

func TestCancelJob_DoesNotUpdateWithoutUserContext(t *testing.T) {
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
	if store.cancelCalled {
		t.Fatal("CancelJob should not be called without user context")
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
	if store.retryCalled {
		t.Fatal("RetryJob should not be called for a non-owner")
	}
}

func TestRetryJob_DoesNotUpdateWithoutUserContext(t *testing.T) {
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
	if store.retryCalled {
		t.Fatal("RetryJob should not be called without user context")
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
