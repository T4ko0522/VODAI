package api

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
)

func TestResolveUserID_FromContext(t *testing.T) {
	t.Parallel()
	req := httptest.NewRequest(http.MethodGet, "/conversations?user_id=attacker", nil)
	req = req.WithContext(auth.WithUserID(req.Context(), "ctx-user"))

	got, err := resolveUserID(req)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if got != "ctx-user" {
		t.Fatalf("resolveUserID: got %q, want ctx-user", got)
	}
}

func TestResolveUserID_RejectsWhenNoContextUser(t *testing.T) {
	t.Parallel()
	// IDOR 回帰防止: service token 経路で X-Vodai-User-Id が無い (= context に
	// user が無い) とき、query/body の user_id を fallback として採用しない。
	req := httptest.NewRequest(http.MethodGet, "/conversations?user_id=attacker", nil)

	if _, err := resolveUserID(req); err == nil {
		t.Fatal("resolveUserID must reject when the request context has no user_id")
	}
}
