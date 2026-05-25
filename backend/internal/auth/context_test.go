package auth_test

import (
	"context"
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
)

func TestUserIDFromContext_Empty(t *testing.T) {
	got, ok := auth.UserIDFromContext(context.Background())
	if ok {
		t.Errorf("expected ok=false for empty context, got user_id=%q", got)
	}
}

func TestWithUserID_RoundTrip(t *testing.T) {
	ctx := auth.WithUserID(context.Background(), "user-123")
	got, ok := auth.UserIDFromContext(ctx)
	if !ok {
		t.Fatal("expected ok=true")
	}
	if got != "user-123" {
		t.Errorf("expected user-123, got %q", got)
	}
}

func TestWithUserID_EmptyValueIsTreatedAsAbsent(t *testing.T) {
	ctx := auth.WithUserID(context.Background(), "")
	if _, ok := auth.UserIDFromContext(ctx); ok {
		t.Error("expected empty user_id to be treated as absent")
	}
}

func TestWithServiceToken_RoundTrip(t *testing.T) {
	ctx := auth.WithServiceToken(context.Background())
	if !auth.IsServiceToken(ctx) {
		t.Fatal("expected service token marker")
	}
}

func TestIsServiceToken_Empty(t *testing.T) {
	if auth.IsServiceToken(context.Background()) {
		t.Fatal("expected empty context to have no service token marker")
	}
}
