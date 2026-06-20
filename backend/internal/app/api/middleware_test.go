package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	appapi "github.com/T4ko0522/VODAI/backend/internal/app/api"
	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

// captureLogger returns a slog.Logger writing JSON lines into buf so tests can
// assert which fields ended up on each record.
func captureLogger(buf *bytes.Buffer) *slog.Logger {
	return slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelInfo}))
}

func decodeLogLines(t *testing.T, buf *bytes.Buffer) []map[string]any {
	t.Helper()
	var out []map[string]any
	for _, line := range strings.Split(strings.TrimSpace(buf.String()), "\n") {
		if line == "" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal([]byte(line), &m); err != nil {
			t.Fatalf("decode log line %q: %v", line, err)
		}
		out = append(out, m)
	}
	return out
}

func TestRequestLogging_GeneratesAndEchoesRequestID(t *testing.T) {
	var buf bytes.Buffer
	h := appapi.RequestLogging(captureLogger(&buf), nil, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusTeapot)
	}))

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/jobs/abc", nil)
	h.ServeHTTP(rec, req)

	got := rec.Header().Get(appapi.HeaderRequestID)
	if got == "" {
		t.Fatal("expected X-Request-ID response header to be set")
	}

	lines := decodeLogLines(t, &buf)
	if len(lines) != 1 {
		t.Fatalf("expected 1 access log line, got %d", len(lines))
	}
	access := lines[0]
	if access["request_id"] != got {
		t.Errorf("access log request_id = %v, want %v", access["request_id"], got)
	}
	if access["status"] != float64(http.StatusTeapot) {
		t.Errorf("access log status = %v, want %d", access["status"], http.StatusTeapot)
	}
	if _, ok := access["duration_ms"]; !ok {
		t.Error("access log missing duration_ms")
	}
	if access["method"] != http.MethodGet || access["path"] != "/jobs/abc" {
		t.Errorf("access log method/path = %v/%v", access["method"], access["path"])
	}
}

func TestRequestLogging_HonorsInboundRequestID(t *testing.T) {
	var buf bytes.Buffer
	const inbound = "11111111-2222-3333-4444-555555555555"

	h := appapi.RequestLogging(captureLogger(&buf), nil, http.HandlerFunc(func(_ http.ResponseWriter, _ *http.Request) {}))

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.Header.Set(appapi.HeaderRequestID, inbound)
	h.ServeHTTP(rec, req)

	if rec.Header().Get(appapi.HeaderRequestID) != inbound {
		t.Errorf("response X-Request-ID = %q, want inbound %q", rec.Header().Get(appapi.HeaderRequestID), inbound)
	}
	lines := decodeLogLines(t, &buf)
	if len(lines) != 1 || lines[0]["request_id"] != inbound {
		t.Errorf("access log request_id = %v, want %q", lines, inbound)
	}
}

func TestRequestLogging_InjectsRequestScopedLogger(t *testing.T) {
	var buf bytes.Buffer
	var handlerRequestID any

	h := appapi.RequestLogging(captureLogger(&buf), nil, http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		// A handler-level log must carry the same request_id as the access log.
		logger.FromContext(r.Context()).Info("handler ran")
	}))

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	h.ServeHTTP(rec, req)

	lines := decodeLogLines(t, &buf)
	if len(lines) != 2 {
		t.Fatalf("expected handler log + access log (2 lines), got %d", len(lines))
	}
	for _, l := range lines {
		if l["request_id"] == nil || l["request_id"] == "" {
			t.Errorf("log line missing request_id: %v", l)
		}
		handlerRequestID = l["request_id"]
	}
	if handlerRequestID != rec.Header().Get(appapi.HeaderRequestID) {
		t.Errorf("logged request_id %v != echoed header %q", handlerRequestID, rec.Header().Get(appapi.HeaderRequestID))
	}
}

func TestRequestLogging_AccessLogCarriesUserIDAfterAuth(t *testing.T) {
	var buf bytes.Buffer
	server := appapi.NewServer(captureLogger(&buf), nil, []string{testServiceToken}, nil)

	// WithAuth resolves the proxied user_id and binds it onto the request
	// logger; the access middleware must then report it.
	authed := server.WithAuth(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	h := appapi.RequestLogging(captureLogger(&buf), nil, authed)

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	req.Header.Set("Authorization", "Bearer "+testServiceToken)
	req.Header.Set("X-Vodai-User-Id", "user-42")
	h.ServeHTTP(rec, req)

	lines := decodeLogLines(t, &buf)
	if len(lines) == 0 {
		t.Fatal("expected at least the access log line")
	}
	access := lines[len(lines)-1]
	if access["user_id"] != "user-42" {
		t.Errorf("access log user_id = %v, want user-42", access["user_id"])
	}
	if access["request_id"] == nil {
		t.Error("access log missing request_id")
	}
}

// flushProbe is a ResponseWriter that records whether Flush was forwarded to
// it, so the test can assert the statusWriter wrapper transparently exposes the
// underlying Flusher (required for the SSE chat stream handler).
type flushProbe struct {
	http.ResponseWriter
	flushed bool
}

func (p *flushProbe) Flush() { p.flushed = true }

func TestRequestLogging_PassesThroughFlusher(t *testing.T) {
	var buf bytes.Buffer
	probe := &flushProbe{ResponseWriter: httptest.NewRecorder()}

	var (
		sawFlusher bool
		unwrapped  http.ResponseWriter
	)
	h := appapi.RequestLogging(captureLogger(&buf), nil, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		f, ok := w.(http.Flusher)
		sawFlusher = ok
		if ok {
			f.Flush()
		}
		if u, okU := w.(interface{ Unwrap() http.ResponseWriter }); okU {
			unwrapped = u.Unwrap()
		}
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest(http.MethodGet, "/chat/messages/x/stream", nil)
	h.ServeHTTP(probe, req)

	if !sawFlusher {
		t.Fatal("wrapped writer must satisfy http.Flusher so SSE handler can stream")
	}
	if !probe.flushed {
		t.Error("Flush was not forwarded to the underlying ResponseWriter")
	}
	if unwrapped != probe {
		t.Errorf("Unwrap = %v, want underlying probe %v", unwrapped, probe)
	}
}

func TestFromContext_FallsBackToDefault(t *testing.T) {
	// Sanity: a bare context yields a usable logger (no panic / nil).
	if logger.FromContext(context.Background()) == nil {
		t.Fatal("FromContext returned nil for empty context")
	}
	if logger.HasLogger(context.Background()) {
		t.Error("HasLogger should be false for empty context")
	}
}
