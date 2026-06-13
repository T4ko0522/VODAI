package postgres

import (
	"encoding/json"
	"testing"
	"time"
)

func TestClampWeightBounds(t *testing.T) {
	t.Parallel()

	if got := clampWeight(-1); got != minPreferenceWeight {
		t.Fatalf("lower clamp: got %v, want %v", got, minPreferenceWeight)
	}
	if got := clampWeight(101); got != maxPreferenceWeight {
		t.Fatalf("upper clamp: got %v, want %v", got, maxPreferenceWeight)
	}
	if got := clampWeight(2.5); got != 2.5 {
		t.Fatalf("middle value: got %v, want 2.5", got)
	}
}

func TestMergePreferenceEvidencePreservesFeedbackFields(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 6, 13, 12, 0, 0, 0, time.UTC)
	existing := json.RawMessage(`{"conversation_ids":["conv-1"],"last_extracted_at":"2026-06-12T00:00:00Z"}`)
	incoming := json.RawMessage(`{"conversation_ids":["conv-1","conv-2"],"code_artifact_id":"artifact-1","last_feedback_at":"2026-06-13T00:00:00Z"}`)

	merged, err := mergePreferenceEvidence(existing, incoming, now)
	if err != nil {
		t.Fatalf("mergePreferenceEvidence returned error: %v", err)
	}
	var got struct {
		ConversationIDs []string `json:"conversation_ids"`
		CodeArtifactID  string   `json:"code_artifact_id"`
		LastExtractedAt string   `json:"last_extracted_at"`
		LastFeedbackAt  string   `json:"last_feedback_at"`
	}
	if err := json.Unmarshal(merged, &got); err != nil {
		t.Fatalf("unmarshal merged evidence: %v", err)
	}
	if len(got.ConversationIDs) != 2 || got.ConversationIDs[0] != "conv-1" || got.ConversationIDs[1] != "conv-2" {
		t.Fatalf("conversation ids: got %v, want [conv-1 conv-2]", got.ConversationIDs)
	}
	if got.CodeArtifactID != "artifact-1" {
		t.Fatalf("code artifact id: got %q, want artifact-1", got.CodeArtifactID)
	}
	if got.LastExtractedAt != "2026-06-12T00:00:00Z" {
		t.Fatalf("last extracted at: got %q", got.LastExtractedAt)
	}
	if got.LastFeedbackAt != now.Format(time.RFC3339) {
		t.Fatalf("last feedback at: got %q, want %q", got.LastFeedbackAt, now.Format(time.RFC3339))
	}
}
