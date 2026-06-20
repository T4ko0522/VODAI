package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	"github.com/T4ko0522/VODAI/backend/internal/renderworker"
	"github.com/T4ko0522/VODAI/backend/internal/usecase/codegen"
)

// jobInputError is a structured validation failure for a job's `input` payload.
//
// It carries a stable Code for the client to branch on and a Message that is
// safe to expose verbatim. Raw json.Decoder errors (which can echo back
// attacker-controlled fragments and field names) are never wrapped into
// Message; the handler logs the original error separately for diagnosis.
type jobInputError struct {
	Code    string
	Message string
}

func (e *jobInputError) Error() string {
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

const (
	// errCodeInputNotObject is returned when `input` is not a JSON object.
	errCodeInputNotObject = "ERR_JOB_INPUT_NOT_OBJECT"
	// errCodeInputMalformed is returned when `input` cannot be decoded into
	// the type-specific struct (unknown field, wrong value type, etc.).
	errCodeInputMalformed = "ERR_JOB_INPUT_MALFORMED"
	// errCodeInputMissingField is returned when a required field is absent
	// or blank.
	errCodeInputMissingField = "ERR_JOB_INPUT_MISSING_FIELD"
	// errCodeInputInvalidValue is returned when a field is present but holds
	// a value outside the allowed range.
	errCodeInputInvalidValue = "ERR_JOB_INPUT_INVALID_VALUE"
)

// validateJobInput checks the raw `input` payload against the contract for the
// given job type before the job is enqueued. It returns a *jobInputError on
// failure so the handler can emit a stable error_code plus a public message
// without leaking decode internals.
//
// Required fields are limited to the ones the worker actually dereferences:
//   - render:  artifact_manifest_key, composition_id (used to reconstruct the
//     workspace and build the Remotion entry); fps/width/height must be >= 0.
//   - codegen: requirements.summary (drives the code LLM prompt).
//   - analyze / plan: no dedicated worker struct yet, so only the minimal
//     "must be a JSON object" check applies.
//
// user_id / project_id are intentionally NOT validated here: the handler
// overrides them from the authenticated context, so any values in `input`
// are non-authoritative.
func validateJobInput(jobType job.Type, raw json.RawMessage) error {
	if !isJSONObject(raw) {
		return &jobInputError{
			Code:    errCodeInputNotObject,
			Message: "input must be a JSON object",
		}
	}

	switch jobType {
	case job.TypeRender:
		return validateRenderInput(raw)
	case job.TypeCodegen:
		return validateCodegenInput(raw)
	case job.TypeAnalyze, job.TypePlan:
		// No dedicated worker input contract yet; the object-shape check
		// above is the agreed minimum.
		return nil
	case job.TypeChatUnderstanding:
		// chat_understanding is enqueued internally by the chat handler and
		// is not exposed via the generic POST /jobs/{type} routes. Apply the
		// object-shape check only.
		return nil
	default:
		return nil
	}
}

func validateRenderInput(raw json.RawMessage) error {
	var input renderworker.RenderJobInput
	if err := decodeStrict(raw, &input); err != nil {
		return malformedInputError()
	}
	if input.ArtifactManifestKey == "" {
		return missingFieldError("artifact_manifest_key")
	}
	if input.CompositionID == "" {
		return missingFieldError("composition_id")
	}
	if input.FPS < 0 || input.Width < 0 || input.Height < 0 {
		return &jobInputError{
			Code:    errCodeInputInvalidValue,
			Message: "fps, width, and height must not be negative",
		}
	}
	return nil
}

func validateCodegenInput(raw json.RawMessage) error {
	var input codegen.JobInput
	if err := decodeStrict(raw, &input); err != nil {
		return malformedInputError()
	}
	// Internal-linkage fields must never come from the public route: the chat
	// executor sets them on its internal enqueue. assistant_message_id in
	// particular selects the SSE publish channel, so accepting it here would
	// let a caller target another conversation's stream. user_id / project_id
	// are authoritative from the auth context, not the body.
	if input.AssistantMessageID != "" || input.UserID != "" || input.ProjectID != "" {
		return &jobInputError{
			Code:    errCodeInputInvalidValue,
			Message: "user_id, project_id, and assistant_message_id must not be set on input",
		}
	}
	if input.Requirements.Summary == "" {
		return missingFieldError("requirements.summary")
	}
	return nil
}

// decodeStrict unmarshals raw into v rejecting unknown fields and trailing
// content so malformed or padded payloads are caught at the boundary.
func decodeStrict(raw json.RawMessage, v any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return err
	}
	// A second decode must hit EOF; anything else means trailing tokens
	// (e.g. `{...} {...}`) which we reject as malformed input.
	if err := dec.Decode(&json.RawMessage{}); !errors.Is(err, io.EOF) {
		return errors.New("unexpected trailing content")
	}
	return nil
}

// isJSONObject reports whether raw is a syntactically valid JSON object.
func isJSONObject(raw json.RawMessage) bool {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || trimmed[0] != '{' {
		return false
	}
	return json.Valid(trimmed)
}

func malformedInputError() *jobInputError {
	return &jobInputError{
		Code:    errCodeInputMalformed,
		Message: "input does not match the expected schema for this job type",
	}
}

func missingFieldError(field string) *jobInputError {
	return &jobInputError{
		Code:    errCodeInputMissingField,
		Message: fmt.Sprintf("%s is required", field),
	}
}
