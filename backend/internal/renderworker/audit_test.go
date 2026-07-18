package renderworker

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/domain/audit"
	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
)

func TestBuildRenderAuditLog(t *testing.T) {
	t.Parallel()

	input := json.RawMessage(`{"artifact_manifest_key":"artifacts/u1/p1/a1/manifest.json","composition_id":"Main"}`)
	inputSum := sha256.Sum256(input)
	wantHash := "sha256:" + hex.EncodeToString(inputSum[:])

	baseJob := job.Job{
		ID:        "11111111-1111-1111-1111-111111111111",
		UserID:    "22222222-2222-2222-2222-222222222222",
		ProjectID: "33333333-3333-3333-3333-333333333333",
		Input:     input,
	}
	policy := SandboxPolicy{
		Image:       "vodai-render-sandbox@sha256:deadbeef",
		TimeoutMs:   600000,
		MemoryBytes: 4 << 30,
		NanoCPUs:    2_000_000_000,
		PidsLimit:   1024,
	}

	tests := []struct {
		name          string
		action        string
		errorCode     string
		manifestKey   string
		wantErrorCode string // diff 内の error_code ("" なら省略を期待)
	}{
		{
			name:        "done omits error_code",
			action:      auditActionRenderDone,
			errorCode:   "",
			manifestKey: "artifacts/u1/p1/a1/manifest.json",
		},
		{
			name:          "failed carries category code",
			action:        auditActionRenderFailed,
			errorCode:     ErrTransientNetwork,
			manifestKey:   "artifacts/u1/p1/a1/manifest.json",
			wantErrorCode: ErrTransientNetwork,
		},
		{
			name:          "dlq without parsed manifest key",
			action:        auditActionRenderDLQ,
			errorCode:     ErrPermanentManifest,
			manifestKey:   "",
			wantErrorCode: ErrPermanentManifest,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			entry := buildRenderAuditLog(baseJob, policy, tt.action, tt.errorCode, tt.manifestKey)

			if entry.UserID != baseJob.UserID {
				t.Errorf("UserID = %q, want %q", entry.UserID, baseJob.UserID)
			}
			if entry.Actor != audit.ActorWorker {
				t.Errorf("Actor = %q, want %q", entry.Actor, audit.ActorWorker)
			}
			if entry.Action != tt.action {
				t.Errorf("Action = %q, want %q", entry.Action, tt.action)
			}
			if entry.EntityTable != "render_jobs" {
				t.Errorf("EntityTable = %q, want render_jobs", entry.EntityTable)
			}
			if entry.EntityID != baseJob.ID {
				t.Errorf("EntityID = %q, want %q", entry.EntityID, baseJob.ID)
			}

			var diff map[string]any
			if err := json.Unmarshal(entry.Diff, &diff); err != nil {
				t.Fatalf("unmarshal diff: %v", err)
			}
			if got := diff["input_hash"]; got != wantHash {
				t.Errorf("input_hash = %v, want %q", got, wantHash)
			}
			if got := diff["builder_image"]; got != policy.Image {
				t.Errorf("builder_image = %v, want %q", got, policy.Image)
			}
			if got := diff["policy_version"]; got != RenderPolicyVersion {
				t.Errorf("policy_version = %v, want %q", got, RenderPolicyVersion)
			}
			if tt.wantErrorCode == "" {
				if _, ok := diff["error_code"]; ok {
					t.Errorf("error_code should be omitted, got %v", diff["error_code"])
				}
			} else if got := diff["error_code"]; got != tt.wantErrorCode {
				t.Errorf("error_code = %v, want %q", got, tt.wantErrorCode)
			}
			if tt.manifestKey == "" {
				if _, ok := diff["artifact_manifest_key"]; ok {
					t.Errorf("artifact_manifest_key should be omitted, got %v", diff["artifact_manifest_key"])
				}
			} else if got := diff["artifact_manifest_key"]; got != tt.manifestKey {
				t.Errorf("artifact_manifest_key = %v, want %q", got, tt.manifestKey)
			}

			limits, ok := diff["limits"].(map[string]any)
			if !ok {
				t.Fatalf("limits missing or not an object: %v", diff["limits"])
			}
			if got := limits["memory_bytes"]; got != float64(policy.MemoryBytes) {
				t.Errorf("limits.memory_bytes = %v, want %d", got, policy.MemoryBytes)
			}
			if got := limits["nano_cpus"]; got != float64(policy.NanoCPUs) {
				t.Errorf("limits.nano_cpus = %v, want %d", got, policy.NanoCPUs)
			}
			if got := limits["pids_limit"]; got != float64(policy.PidsLimit) {
				t.Errorf("limits.pids_limit = %v, want %d", got, policy.PidsLimit)
			}
			if got := limits["timeout_ms"]; got != float64(policy.TimeoutMs) {
				t.Errorf("limits.timeout_ms = %v, want %d", got, policy.TimeoutMs)
			}
		})
	}
}
