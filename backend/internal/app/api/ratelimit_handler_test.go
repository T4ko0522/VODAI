package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

type fakeRateLimiter struct {
	decision  infraredis.RateLimitDecision
	err       error
	gotKey    string
	gotLimit  int
	gotWindow time.Duration
	calls     int
}

func (f *fakeRateLimiter) Allow(_ context.Context, key string, limit int, window time.Duration) (infraredis.RateLimitDecision, error) {
	f.calls++
	f.gotKey = key
	f.gotLimit = limit
	f.gotWindow = window
	return f.decision, f.err
}

func newRateLimitTestHandler(l rateLimiter) *RateLimitHandler {
	return NewRateLimitHandler(l, slog.New(slog.NewTextHandler(io.Discard, nil)))
}

func rlRequest(body string, serviceToken bool) *http.Request {
	req := httptest.NewRequest(http.MethodPost, "/internal/rate-limit/check", bytes.NewReader([]byte(body)))
	if serviceToken {
		req = req.WithContext(auth.WithServiceToken(req.Context()))
	}
	return req
}

func TestRateLimitCheck_RejectsNonServiceToken(t *testing.T) {
	t.Parallel()
	lim := &fakeRateLimiter{}
	rec := httptest.NewRecorder()
	newRateLimitTestHandler(lim).handleCheck(rec, rlRequest(`{"key":"auth:1.2.3.4","limit":10,"window_ms":60000}`, false))

	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", rec.Code)
	}
	if lim.calls != 0 {
		t.Fatalf("limiter must not be called without service token, got %d calls", lim.calls)
	}
}

func TestRateLimitCheck_ValidationErrors(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name string
		body string
	}{
		{"invalid json", `{`},
		{"empty key", `{"key":"","limit":10,"window_ms":60000}`},
		{"zero limit", `{"key":"auth:x","limit":0,"window_ms":60000}`},
		{"limit too large", `{"key":"auth:x","limit":2000000,"window_ms":60000}`},
		{"zero window", `{"key":"auth:x","limit":10,"window_ms":0}`},
		{"window too large", `{"key":"auth:x","limit":10,"window_ms":99999999999}`},
		{"key bad charset", `{"key":"auth:<script>","limit":10,"window_ms":60000}`},
		{"key with whitespace", `{"key":"auth: 1.2.3.4 evil","limit":10,"window_ms":60000}`},
		{"key too long", `{"key":"auth:` + strings.Repeat("a", 300) + `","limit":10,"window_ms":60000}`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			lim := &fakeRateLimiter{}
			rec := httptest.NewRecorder()
			newRateLimitTestHandler(lim).handleCheck(rec, rlRequest(tc.body, true))
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("expected 400, got %d (body=%s)", rec.Code, rec.Body.String())
			}
			if lim.calls != 0 {
				t.Fatalf("limiter must not be called on validation failure")
			}
		})
	}
}

func TestRateLimitCheck_LimiterErrorReturns503(t *testing.T) {
	t.Parallel()
	lim := &fakeRateLimiter{err: errors.New("redis down")}
	rec := httptest.NewRecorder()
	newRateLimitTestHandler(lim).handleCheck(rec, rlRequest(`{"key":"auth:1.2.3.4","limit":10,"window_ms":60000}`, true))

	if rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("expected 503, got %d", rec.Code)
	}
	// 生エラー文字列がレスポンスに漏れないこと。
	if body := rec.Body.String(); strings.Contains(body, "redis down") {
		t.Fatalf("internal error leaked into response: %s", body)
	}
}

func TestRateLimitCheck_AllowedAndDenied(t *testing.T) {
	t.Parallel()

	allow := &fakeRateLimiter{decision: infraredis.RateLimitDecision{Allowed: true, Remaining: 9, ResetMs: 60000}}
	rec := httptest.NewRecorder()
	newRateLimitTestHandler(allow).handleCheck(rec, rlRequest(`{"key":"auth:1.2.3.4","limit":10,"window_ms":60000}`, true))
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var resp rateLimitCheckResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if !resp.Success || resp.Remaining != 9 || resp.ResetMs != 60000 {
		t.Fatalf("unexpected response: %+v", resp)
	}
	// key は名前空間プレフィックス付き、limit/window がそのまま渡ること。
	if allow.gotKey != "rl:auth:1.2.3.4" {
		t.Fatalf("expected namespaced key, got %q", allow.gotKey)
	}
	if allow.gotLimit != 10 || allow.gotWindow != 60*time.Second {
		t.Fatalf("limit/window not forwarded: %d / %s", allow.gotLimit, allow.gotWindow)
	}

	deny := &fakeRateLimiter{decision: infraredis.RateLimitDecision{Allowed: false, Remaining: 0, ResetMs: 1234}}
	rec2 := httptest.NewRecorder()
	newRateLimitTestHandler(deny).handleCheck(rec2, rlRequest(`{"key":"auth:1.2.3.4","limit":10,"window_ms":60000}`, true))
	var resp2 rateLimitCheckResponse
	_ = json.Unmarshal(rec2.Body.Bytes(), &resp2)
	if rec2.Code != http.StatusOK || resp2.Success {
		t.Fatalf("expected 200 with success=false, got code=%d resp=%+v", rec2.Code, resp2)
	}
}
