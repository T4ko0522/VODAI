package redis

import (
	"encoding/json"
	"testing"
	"time"
)

func TestJobMessageRoundTrip(t *testing.T) {
	t.Parallel()

	original := JobMessage{
		JobID:       "job-123",
		UserID:      "user-456",
		ProjectID:   "proj-789",
		Type:        "analyze",
		Input:       json.RawMessage(`{"asset_id":"a1","file_key":"projects/p/assets/a1/original.mp4"}`),
		Attempt:     1,
		MaxAttempts: 3,
		CreatedAt:   time.Date(2026, 4, 12, 0, 0, 0, 0, time.UTC),
	}

	data, err := json.Marshal(original)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}

	var decoded JobMessage
	if err := json.Unmarshal(data, &decoded); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	if decoded.JobID != original.JobID {
		t.Errorf("job_id: got %q, want %q", decoded.JobID, original.JobID)
	}
	if decoded.UserID != original.UserID {
		t.Errorf("user_id: got %q, want %q", decoded.UserID, original.UserID)
	}
	if decoded.ProjectID != original.ProjectID {
		t.Errorf("project_id: got %q, want %q", decoded.ProjectID, original.ProjectID)
	}
	if decoded.Type != original.Type {
		t.Errorf("type: got %q, want %q", decoded.Type, original.Type)
	}
	if decoded.Attempt != original.Attempt {
		t.Errorf("attempt: got %d, want %d", decoded.Attempt, original.Attempt)
	}
	if decoded.MaxAttempts != original.MaxAttempts {
		t.Errorf("max_attempts: got %d, want %d", decoded.MaxAttempts, original.MaxAttempts)
	}
	if string(decoded.Input) != string(original.Input) {
		t.Errorf("input: got %s, want %s", decoded.Input, original.Input)
	}
}

func TestResultMessageRoundTrip(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		msg  ResultMessage
	}{
		{
			name: "success",
			msg: ResultMessage{
				JobID:      "job-1",
				Attempt:    1,
				Status:     "done",
				ResultPath: "analysis/u1/p1/a1/job-1",
			},
		},
		{
			name: "failure",
			msg: ResultMessage{
				JobID:     "job-2",
				Attempt:   2,
				Status:    "failed",
				Error:     "pipeline exited with non-zero code",
				ErrorCode: "ERR_PIPELINE_FAILED",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			data, err := json.Marshal(tt.msg)
			if err != nil {
				t.Fatalf("marshal: %v", err)
			}

			var decoded ResultMessage
			if err := json.Unmarshal(data, &decoded); err != nil {
				t.Fatalf("unmarshal: %v", err)
			}

			if decoded.JobID != tt.msg.JobID {
				t.Errorf("job_id: got %q, want %q", decoded.JobID, tt.msg.JobID)
			}
			if decoded.Status != tt.msg.Status {
				t.Errorf("status: got %q, want %q", decoded.Status, tt.msg.Status)
			}
			if decoded.Error != tt.msg.Error {
				t.Errorf("error: got %q, want %q", decoded.Error, tt.msg.Error)
			}
			if decoded.ErrorCode != tt.msg.ErrorCode {
				t.Errorf("error_code: got %q, want %q", decoded.ErrorCode, tt.msg.ErrorCode)
			}
			if decoded.ResultPath != tt.msg.ResultPath {
				t.Errorf("result_path: got %q, want %q", decoded.ResultPath, tt.msg.ResultPath)
			}
		})
	}
}

func TestResultMessageOmitsEmptyFields(t *testing.T) {
	t.Parallel()

	msg := ResultMessage{
		JobID:      "job-ok",
		Status:     "done",
		ResultPath: "analysis/u/p/a",
	}

	data, err := json.Marshal(msg)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}

	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		t.Fatalf("unmarshal to map: %v", err)
	}

	if _, ok := raw["error"]; ok {
		t.Error("expected 'error' field to be omitted for empty string")
	}
	if _, ok := raw["error_code"]; ok {
		t.Error("expected 'error_code' field to be omitted for empty string")
	}
}

func TestQueueKeyPrefixes(t *testing.T) {
	t.Parallel()

	if JobQueuePrefix != "vodai:jobs:" {
		t.Errorf("JobQueuePrefix: got %q, want %q", JobQueuePrefix, "vodai:jobs:")
	}
	if ResultQueuePrefix != "vodai:results:" {
		t.Errorf("ResultQueuePrefix: got %q, want %q", ResultQueuePrefix, "vodai:results:")
	}
}
