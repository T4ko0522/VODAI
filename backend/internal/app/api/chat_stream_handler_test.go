package api

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

func TestEmitTerminalFailedCopiesErrorFieldsFromMetadata(t *testing.T) {
	t.Parallel()

	rec := httptest.NewRecorder()
	emitTerminalFailed(rec, rec, json.RawMessage(`{"error_code":"ERR_CHAT_LLM","error":"temporary llm error"}`))

	body := rec.Body.String()
	if !strings.HasPrefix(body, "event: failed\n") {
		t.Fatalf("expected failed SSE event, got %q", body)
	}
	data := strings.TrimPrefix(strings.TrimSpace(strings.TrimPrefix(body, "event: failed\n")), "data: ")

	var event infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &event); err != nil {
		t.Fatalf("unmarshal event: %v", err)
	}
	if event.ErrorCode != "ERR_CHAT_LLM" {
		t.Fatalf("error_code: got %q", event.ErrorCode)
	}
	if event.Error != "temporary llm error" {
		t.Fatalf("error: got %q", event.Error)
	}
}
