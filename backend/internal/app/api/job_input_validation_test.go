package api

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
)

// doCreateJobRequest issues a POST against handleCreateJob for the given type
// with the supplied body and an authenticated user context.
func doCreateJobRequest(t *testing.T, store jobStore, jobType job.Type, body string) *httptest.ResponseRecorder {
	t.Helper()
	server := newJobAuthzTestServer(store)
	req := httptest.NewRequest(http.MethodPost, "/jobs/"+string(jobType), strings.NewReader(body))
	req = req.WithContext(auth.WithUserID(req.Context(), "auth-user"))
	rec := httptest.NewRecorder()
	server.handleCreateJob(jobType)(rec, req)
	return rec
}

func TestValidateJobInput_Render(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		wantCode string // "" => valid
	}{
		{
			name:  "valid full payload",
			input: `{"artifact_manifest_key":"manifests/a.json","composition_id":"Main","fps":30,"width":1920,"height":1080,"codec":"h264"}`,
		},
		{
			name:  "valid minimal required",
			input: `{"artifact_manifest_key":"manifests/a.json","composition_id":"Main"}`,
		},
		{
			name:     "missing manifest key",
			input:    `{"composition_id":"Main"}`,
			wantCode: errCodeInputMissingField,
		},
		{
			name:     "missing composition id",
			input:    `{"artifact_manifest_key":"manifests/a.json"}`,
			wantCode: errCodeInputMissingField,
		},
		{
			name:     "negative fps",
			input:    `{"artifact_manifest_key":"manifests/a.json","composition_id":"Main","fps":-1}`,
			wantCode: errCodeInputInvalidValue,
		},
		{
			name:     "unknown field rejected",
			input:    `{"artifact_manifest_key":"manifests/a.json","composition_id":"Main","bogus":1}`,
			wantCode: errCodeInputMalformed,
		},
		{
			name:     "wrong type for fps",
			input:    `{"artifact_manifest_key":"manifests/a.json","composition_id":"Main","fps":"30"}`,
			wantCode: errCodeInputMalformed,
		},
		{
			name:     "not an object",
			input:    `[1,2,3]`,
			wantCode: errCodeInputNotObject,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := validateJobInput(job.TypeRender, []byte(tt.input))
			assertJobInputError(t, err, tt.wantCode)
		})
	}
}

func TestValidateJobInput_Codegen(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		wantCode string
	}{
		{
			name:  "valid with requirements summary",
			input: `{"requirements":{"summary":"add a fade in"}}`,
		},
		{
			name:  "valid with workspace and relevant files",
			input: `{"requirements":{"summary":"add a fade in","actions":[{"type":"edit","description":"x"}]},"workspace":{"files":[{"path":"src/Root.tsx","content":"x","language":"tsx"}]},"relevant_files":["src/Root.tsx"]}`,
		},
		{
			name:     "missing requirements summary",
			input:    `{"requirements":{"actions":[]}}`,
			wantCode: errCodeInputMissingField,
		},
		{
			name:     "empty object missing requirements",
			input:    `{}`,
			wantCode: errCodeInputMissingField,
		},
		{
			name:     "unknown field rejected",
			input:    `{"requirements":{"summary":"x"},"extra":true}`,
			wantCode: errCodeInputMalformed,
		},
		{
			name:     "not an object",
			input:    `"just a string"`,
			wantCode: errCodeInputNotObject,
		},
		{
			name:     "rejects injected assistant_message_id",
			input:    `{"requirements":{"summary":"x"},"assistant_message_id":"00000000-0000-0000-0000-000000000000"}`,
			wantCode: errCodeInputInvalidValue,
		},
		{
			name:     "rejects injected user_id",
			input:    `{"requirements":{"summary":"x"},"user_id":"attacker"}`,
			wantCode: errCodeInputInvalidValue,
		},
		{
			name:     "rejects injected project_id",
			input:    `{"requirements":{"summary":"x"},"project_id":"other-project"}`,
			wantCode: errCodeInputInvalidValue,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := validateJobInput(job.TypeCodegen, []byte(tt.input))
			assertJobInputError(t, err, tt.wantCode)
		})
	}
}

func TestValidateJobInput_AnalyzeAndPlanAcceptAnyObject(t *testing.T) {
	for _, jobType := range []job.Type{job.TypeAnalyze, job.TypePlan} {
		t.Run(string(jobType), func(t *testing.T) {
			if err := validateJobInput(jobType, []byte(`{}`)); err != nil {
				t.Fatalf("empty object should be valid for %s: %v", jobType, err)
			}
			if err := validateJobInput(jobType, []byte(`{"anything":"goes","nested":{"k":1}}`)); err != nil {
				t.Fatalf("arbitrary object should be valid for %s: %v", jobType, err)
			}
			err := validateJobInput(jobType, []byte(`42`))
			assertJobInputError(t, err, errCodeInputNotObject)
		})
	}
}

func TestValidateJobInput_RejectsNonObjectShapes(t *testing.T) {
	cases := []string{`[]`, `null`, `"text"`, `123`, `true`, ``, `   `, `{`}
	for _, raw := range cases {
		err := validateJobInput(job.TypeRender, []byte(raw))
		assertJobInputError(t, err, errCodeInputNotObject)
	}
}

func TestHandleCreateJob_RejectsInvalidInput(t *testing.T) {
	store := &fakeJobStore{}
	rec := doCreateJobRequest(t, store, job.TypeRender, `{"user_id":"u","project_id":"p","input":{"composition_id":"Main"}}`)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d body=%s", rec.Code, rec.Body.String())
	}
	body := decodeJSONBody(t, rec.Body.Bytes())
	if body["error_code"] != errCodeInputMissingField {
		t.Fatalf("expected error_code %s, got %v", errCodeInputMissingField, body["error_code"])
	}
	if store.createParams != nil {
		t.Fatal("CreateJob must not be called when input validation fails")
	}
}

func TestHandleCreateJob_DoesNotLeakDecoderDetail(t *testing.T) {
	store := &fakeJobStore{}
	// Unknown field "secretField" must not be echoed back to the client.
	rec := doCreateJobRequest(t, store, job.TypeRender,
		`{"user_id":"u","project_id":"p","input":{"artifact_manifest_key":"k","composition_id":"c","secretField":"leak-me"}}`)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", rec.Code)
	}
	if strings.Contains(rec.Body.String(), "secretField") || strings.Contains(rec.Body.String(), "leak-me") {
		t.Fatalf("decoder internals leaked into response: %s", rec.Body.String())
	}
	body := decodeJSONBody(t, rec.Body.Bytes())
	if body["error_code"] != errCodeInputMalformed {
		t.Fatalf("expected error_code %s, got %v", errCodeInputMalformed, body["error_code"])
	}
}

func TestHandleCreateJob_ValidRenderInputSucceeds(t *testing.T) {
	store := &fakeJobStore{}
	rec := doCreateJobRequest(t, store, job.TypeRender,
		`{"project_id":"proj-1","input":{"artifact_manifest_key":"manifests/a.json","composition_id":"Main","fps":30}}`)

	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.createParams == nil {
		t.Fatal("expected CreateJob to be called")
	}
	if store.createParams.Type != job.TypeRender {
		t.Fatalf("expected type render, got %s", store.createParams.Type)
	}
}

func TestHandleCreateJob_ValidCodegenInputSucceeds(t *testing.T) {
	store := &fakeJobStore{}
	rec := doCreateJobRequest(t, store, job.TypeCodegen,
		`{"project_id":"proj-1","input":{"requirements":{"summary":"add fade"}}}`)

	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.createParams == nil || store.createParams.Type != job.TypeCodegen {
		t.Fatalf("expected codegen CreateJob call, got %+v", store.createParams)
	}
}

func TestHandleCreateJob_EmptyInputDefaultsToObject(t *testing.T) {
	// analyze has no required fields, so omitting input entirely (defaulted
	// to "{}") must succeed.
	store := &fakeJobStore{}
	rec := doCreateJobRequest(t, store, job.TypeAnalyze, `{"project_id":"proj-1"}`)

	if rec.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d body=%s", rec.Code, rec.Body.String())
	}
	if store.createParams == nil {
		t.Fatal("expected CreateJob to be called")
	}
	if string(store.createParams.Input) != `{}` {
		t.Fatalf("expected defaulted input {}, got %s", string(store.createParams.Input))
	}
}

func TestHandleGetJob_OwnerCanReadOwnJob(t *testing.T) {
	store := &fakeJobStore{
		jobs: map[string]job.Job{
			"job-1": {ID: "job-1", UserID: "owner-user", Status: job.StatusQueued},
		},
	}
	server := newJobAuthzTestServer(store)
	req := requestWithUser(http.MethodGet, "/jobs/job-1", "owner-user")
	req.SetPathValue("jobId", "job-1")
	rec := httptest.NewRecorder()

	server.handleGetJob(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	body := decodeJSONBody(t, rec.Body.Bytes())
	jobObj, ok := body["job"].(map[string]any)
	if !ok {
		t.Fatalf("expected job object in response, got %v", body)
	}
	if jobObj["id"] != "job-1" {
		t.Fatalf("expected job id job-1, got %v", jobObj["id"])
	}
}

func assertJobInputError(t *testing.T, err error, wantCode string) {
	t.Helper()
	if wantCode == "" {
		if err != nil {
			t.Fatalf("expected valid input, got error: %v", err)
		}
		return
	}
	if err == nil {
		t.Fatalf("expected error with code %s, got nil", wantCode)
	}
	var inputErr *jobInputError
	if !errors.As(err, &inputErr) {
		t.Fatalf("expected *jobInputError, got %T: %v", err, err)
	}
	if inputErr.Code != wantCode {
		t.Fatalf("expected error_code %s, got %s", wantCode, inputErr.Code)
	}
}
