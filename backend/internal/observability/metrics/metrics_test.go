package metrics_test

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/observability/metrics"
)

// TestNew_NoDuplicateRegistration verifies constructing two Metrics instances
// does not panic (each owns its own registry).
func TestNew_NoDuplicateRegistration(t *testing.T) {
	_ = metrics.New()
	_ = metrics.New() // must not panic on duplicate registration
}

// TestMetricsExposed checks the six required collectors appear on /metrics
// after being touched, with the vodai_<subsystem>_<name>_<unit> naming.
func TestMetricsExposed(t *testing.T) {
	m := metrics.New()
	m.ObserveHTTP("GET", "/jobs/{jobId}", "200", 0.01)
	m.SetQueueDepth("codegen", 3)
	m.IncLLMRequest("gemini-2.0-flash", "success")
	m.ObserveRender("mp4", 12.5)
	m.IncAuthFailure("invalid_token")

	body := scrape(t, m.Handler("", false))
	for _, want := range []string{
		"vodai_http_request_duration_seconds",
		"vodai_http_requests_total",
		"vodai_queue_depth",
		"vodai_llm_requests_total",
		"vodai_render_duration_seconds",
		"vodai_auth_failures_total",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("scrape missing metric %q", want)
		}
	}
}

func TestNormalizeRoute(t *testing.T) {
	cases := map[string]string{
		"/jobs/abc123":                       "/jobs/{jobId}",
		"/jobs/abc123/cancel":                "/jobs/{jobId}/cancel",
		"/jobs/abc/retry":                    "/jobs/{jobId}/retry",
		"/conversations/9f-uuid/messages":    "/conversations/{id}/messages",
		"/conversations":                     "/conversations",
		"/storage/workspace/manifest/upsert": "/storage/workspace/manifest/upsert",
		"/health/ready":                      "/health/ready",
		"/metrics":                           "/metrics",
		"/":                                  "/",
	}
	for in, want := range cases {
		if got := metrics.NormalizeRoute(in); got != want {
			t.Errorf("NormalizeRoute(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestMetricsHandler_TokenAuth(t *testing.T) {
	m := metrics.New()
	const token = "secret-token"
	h := m.Handler(token, true)

	// No credentials → 401.
	if got := status(t, h, newReq("")); got != http.StatusUnauthorized {
		t.Errorf("no token: status = %d, want 401", got)
	}
	// Wrong bearer → 401.
	req := newReq("")
	req.Header.Set("Authorization", "Bearer wrong")
	if got := statusReq(t, h, req); got != http.StatusUnauthorized {
		t.Errorf("wrong token: status = %d, want 401", got)
	}
	// Correct bearer → 200.
	req = newReq("")
	req.Header.Set("Authorization", "Bearer "+token)
	if got := statusReq(t, h, req); got != http.StatusOK {
		t.Errorf("bearer token: status = %d, want 200", got)
	}
	// Correct query param → 200.
	if got := status(t, h, newReq("?token="+token)); got != http.StatusOK {
		t.Errorf("query token: status = %d, want 200", got)
	}
	// Same-length wrong token → 401 (digest compare must still reject).
	req = newReq("")
	req.Header.Set("Authorization", "Bearer secret-tokeX")
	if got := statusReq(t, h, req); got != http.StatusUnauthorized {
		t.Errorf("same-length wrong token: status = %d, want 401", got)
	}
	// Longer wrong token → 401 (length difference must not be a side channel
	// that short-circuits the compare to a different code path).
	if got := status(t, h, newReq("?token="+token+"-extra")); got != http.StatusUnauthorized {
		t.Errorf("longer wrong token: status = %d, want 401", got)
	}
}

func TestMetricsHandler_TokenUnsetProductionDisabled(t *testing.T) {
	m := metrics.New()
	if got := status(t, m.Handler("", true), newReq("")); got != http.StatusServiceUnavailable {
		t.Errorf("prod no token: status = %d, want 503", got)
	}
	if got := status(t, m.Handler("", false), newReq("")); got != http.StatusOK {
		t.Errorf("dev no token: status = %d, want 200 (open)", got)
	}
}

func newReq(rawQuery string) *http.Request {
	return httptest.NewRequest(http.MethodGet, "/metrics"+rawQuery, nil)
}

func status(t *testing.T, h http.Handler, req *http.Request) int {
	t.Helper()
	return statusReq(t, h, req)
}

func statusReq(t *testing.T, h http.Handler, req *http.Request) int {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec.Code
}

func scrape(t *testing.T, h http.Handler) string {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, newReq(""))
	if rec.Code != http.StatusOK {
		t.Fatalf("scrape status = %d", rec.Code)
	}
	b, err := io.ReadAll(rec.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	return string(b)
}
