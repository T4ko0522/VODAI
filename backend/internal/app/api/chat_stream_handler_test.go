package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/domain/job"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

func newDiscardLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

func TestEmitTerminalFailedCopiesErrorFieldsFromMetadata(t *testing.T) {
	t.Parallel()

	rec := httptest.NewRecorder()
	metadata := json.RawMessage(fmt.Sprintf(`{"error_code":%q,"error":"temporary llm error"}`, job.ChatLLMErrorCode))
	emitTerminalFailed(rec, rec, metadata, newDiscardLogger())

	body := rec.Body.String()
	if !strings.HasPrefix(body, "event: failed\n") {
		t.Fatalf("expected failed SSE event, got %q", body)
	}
	data := strings.TrimPrefix(strings.TrimSpace(strings.TrimPrefix(body, "event: failed\n")), "data: ")

	var event infraredis.ChatEvent
	if err := json.Unmarshal([]byte(data), &event); err != nil {
		t.Fatalf("unmarshal event: %v", err)
	}
	if event.ErrorCode != job.ChatLLMErrorCode {
		t.Fatalf("error_code: got %q", event.ErrorCode)
	}
	if event.Error != "temporary llm error" {
		t.Fatalf("error: got %q", event.Error)
	}
}

func TestFailureFieldsFromMetadataLogsOnMalformedJSON(t *testing.T) {
	t.Parallel()

	var buf bytes.Buffer
	log := slog.New(slog.NewTextHandler(&buf, &slog.HandlerOptions{Level: slog.LevelWarn}))

	errMsg, errCode := failureFieldsFromMetadata(json.RawMessage(`not json`), log)
	if errMsg != "" || errCode != "" {
		t.Errorf("malformed metadata must yield empty fields; got error=%q code=%q", errMsg, errCode)
	}
	if !strings.Contains(buf.String(), "decode chat failure metadata for SSE failed") {
		t.Errorf("expected warn log entry; got %q", buf.String())
	}
}

func TestFailureFieldsFromMetadataReturnsEmptyForEmptyMetadata(t *testing.T) {
	t.Parallel()

	var buf bytes.Buffer
	log := slog.New(slog.NewTextHandler(&buf, nil))

	errMsg, errCode := failureFieldsFromMetadata(nil, log)
	if errMsg != "" || errCode != "" {
		t.Errorf("empty metadata must yield empty fields; got error=%q code=%q", errMsg, errCode)
	}
	if buf.Len() != 0 {
		t.Errorf("empty metadata must not log; got %q", buf.String())
	}
}
