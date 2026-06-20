package api_test

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	appapi "github.com/T4ko0522/VODAI/backend/internal/app/api"
	"github.com/T4ko0522/VODAI/backend/internal/auth"
)

const (
	testServiceToken = "service-token-abc"
	testJWTSecret    = "test-secret-do-not-use-in-prod"
)

func newTestServer(t *testing.T, verifier *auth.SupabaseVerifier) *appapi.Server {
	t.Helper()
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	return appapi.NewServer(log, nil, []string{testServiceToken}, verifier)
}

func runWithAuth(t *testing.T, server *appapi.Server, req *http.Request) (*httptest.ResponseRecorder, string) {
	t.Helper()
	var capturedUser string
	handler := server.WithAuth(func(_ http.ResponseWriter, r *http.Request) {
		if uid, ok := auth.UserIDFromContext(r.Context()); ok {
			capturedUser = uid
		}
	})
	rec := httptest.NewRecorder()
	handler(rec, req)
	return rec, capturedUser
}

func TestWithAuth_AcceptsServiceToken(t *testing.T) {
	server := newTestServer(t, nil)
	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	req.Header.Set("Authorization", "Bearer "+testServiceToken)

	rec, capturedUser := runWithAuth(t, server, req)
	if rec.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", rec.Code)
	}
	if capturedUser != "" {
		t.Errorf("service token should not populate user_id, got %q", capturedUser)
	}
}

func TestWithAuth_ServiceTokenPropagatesTrustedUserHeader(t *testing.T) {
	server := newTestServer(t, nil)
	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	req.Header.Set("Authorization", "Bearer "+testServiceToken)
	req.Header.Set("X-Vodai-User-Id", "user-from-next")

	rec, capturedUser := runWithAuth(t, server, req)
	if rec.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", rec.Code)
	}
	if capturedUser != "user-from-next" {
		t.Errorf("expected trusted proxied user_id, got %q", capturedUser)
	}
}

func TestWithAuth_RejectsMissingToken(t *testing.T) {
	server := newTestServer(t, nil)
	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)

	rec, _ := runWithAuth(t, server, req)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", rec.Code)
	}
}

func TestWithAuth_RejectsUnknownTokenWhenJWTVerifierAbsent(t *testing.T) {
	server := newTestServer(t, nil)
	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	req.Header.Set("Authorization", "Bearer not-a-real-token")

	rec, _ := runWithAuth(t, server, req)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", rec.Code)
	}
}

func TestWithAuth_AcceptsValidSupabaseJWT(t *testing.T) {
	verifier := auth.NewSupabaseVerifier([]byte(testJWTSecret))
	server := newTestServer(t, verifier)

	now := time.Now()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": "user-uuid-1",
		"aud": "authenticated",
		"exp": now.Add(time.Hour).Unix(),
		"iat": now.Unix(),
	})
	signed, err := tok.SignedString([]byte(testJWTSecret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	req.Header.Set("Authorization", "Bearer "+signed)

	rec, capturedUser := runWithAuth(t, server, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", rec.Code, rec.Body.String())
	}
	if capturedUser != "user-uuid-1" {
		t.Errorf("expected user-uuid-1 in context, got %q", capturedUser)
	}
}

func TestWithAuth_RejectsInvalidSupabaseJWT(t *testing.T) {
	verifier := auth.NewSupabaseVerifier([]byte(testJWTSecret))
	server := newTestServer(t, verifier)

	now := time.Now()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": "user-uuid-1",
		"aud": "authenticated",
		"exp": now.Add(time.Hour).Unix(),
	})
	signed, err := tok.SignedString([]byte("WRONG-SECRET"))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}

	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	req.Header.Set("Authorization", "Bearer "+signed)

	rec, _ := runWithAuth(t, server, req)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", rec.Code)
	}
}

func TestWithAuth_ServiceTokenStillWorksWhenJWTVerifierConfigured(t *testing.T) {
	verifier := auth.NewSupabaseVerifier([]byte(testJWTSecret))
	server := newTestServer(t, verifier)

	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil).WithContext(context.Background())
	req.Header.Set("Authorization", "Bearer "+testServiceToken)

	rec, capturedUser := runWithAuth(t, server, req)
	if rec.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", rec.Code)
	}
	if capturedUser != "" {
		t.Errorf("service token must not populate user_id, got %q", capturedUser)
	}
}

// fakeAuthMetrics captures IncAuthFailure calls so the auth-failure counter
// wiring can be asserted without a real Prometheus registry.
type fakeAuthMetrics struct {
	reasons []string
}

func (f *fakeAuthMetrics) IncAuthFailure(reason string) {
	f.reasons = append(f.reasons, reason)
}

func TestWithAuth_RecordsAuthFailureMetric(t *testing.T) {
	fake := &fakeAuthMetrics{}
	server := newTestServer(t, nil).WithMetrics(fake)

	// Missing token → missing_token.
	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	rec, _ := runWithAuth(t, server, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("missing token: expected 401, got %d", rec.Code)
	}

	// Bad token (no JWT verifier, not a service token) → invalid_token.
	req = httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	req.Header.Set("Authorization", "Bearer not-a-real-token")
	rec, _ = runWithAuth(t, server, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("bad token: expected 401, got %d", rec.Code)
	}

	if len(fake.reasons) != 2 {
		t.Fatalf("expected 2 auth-failure counts, got %v", fake.reasons)
	}
	if fake.reasons[0] != "missing_token" {
		t.Errorf("first reason = %q, want missing_token", fake.reasons[0])
	}
	if fake.reasons[1] != "invalid_token" {
		t.Errorf("second reason = %q, want invalid_token", fake.reasons[1])
	}
}

func TestWithAuth_SuccessDoesNotRecordFailure(t *testing.T) {
	fake := &fakeAuthMetrics{}
	server := newTestServer(t, nil).WithMetrics(fake)
	req := httptest.NewRequest(http.MethodGet, "/jobs/x", nil)
	req.Header.Set("Authorization", "Bearer "+testServiceToken)
	rec, _ := runWithAuth(t, server, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	if len(fake.reasons) != 0 {
		t.Errorf("expected no auth-failure counts on success, got %v", fake.reasons)
	}
}
