package auth_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
)

const testSecret = "test-secret-do-not-use-in-prod"

func makeToken(t *testing.T, secret string, claims jwt.MapClaims) string {
	t.Helper()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := tok.SignedString([]byte(secret))
	if err != nil {
		t.Fatalf("sign token: %v", err)
	}
	return signed
}

func baseClaims(now time.Time) jwt.MapClaims {
	return jwt.MapClaims{
		"sub": "11111111-2222-3333-4444-555555555555",
		"aud": "authenticated",
		"exp": now.Add(time.Hour).Unix(),
		"iat": now.Unix(),
	}
}

func TestSupabaseVerifier_Verify_ValidToken(t *testing.T) {
	t.Parallel()
	v := auth.NewSupabaseVerifier([]byte(testSecret))
	now := time.Now()
	tokenString := makeToken(t, testSecret, baseClaims(now))

	claims, err := v.Verify(context.Background(), tokenString)
	if err != nil {
		t.Fatalf("Verify failed: %v", err)
	}
	if claims.Subject != "11111111-2222-3333-4444-555555555555" {
		t.Errorf("unexpected subject: %s", claims.Subject)
	}
}

func TestSupabaseVerifier_Verify_EmptyToken(t *testing.T) {
	t.Parallel()
	v := auth.NewSupabaseVerifier([]byte(testSecret))
	_, err := v.Verify(context.Background(), "")
	if !errors.Is(err, auth.ErrInvalidToken) {
		t.Errorf("expected ErrInvalidToken, got: %v", err)
	}
}

func TestSupabaseVerifier_Verify_ExpiredToken(t *testing.T) {
	t.Parallel()
	v := auth.NewSupabaseVerifier([]byte(testSecret))
	now := time.Now()
	claims := baseClaims(now)
	claims["exp"] = now.Add(-1 * time.Hour).Unix()
	claims["iat"] = now.Add(-2 * time.Hour).Unix()
	tokenString := makeToken(t, testSecret, claims)

	_, err := v.Verify(context.Background(), tokenString)
	if !errors.Is(err, auth.ErrInvalidToken) {
		t.Errorf("expected ErrInvalidToken for expired token, got: %v", err)
	}
}

func TestSupabaseVerifier_Verify_WrongSignature(t *testing.T) {
	t.Parallel()
	v := auth.NewSupabaseVerifier([]byte(testSecret))
	now := time.Now()
	tokenString := makeToken(t, "different-secret", baseClaims(now))

	_, err := v.Verify(context.Background(), tokenString)
	if !errors.Is(err, auth.ErrInvalidToken) {
		t.Errorf("expected ErrInvalidToken for wrong signature, got: %v", err)
	}
}

func TestSupabaseVerifier_Verify_WrongAudience(t *testing.T) {
	t.Parallel()
	v := auth.NewSupabaseVerifier([]byte(testSecret))
	now := time.Now()
	claims := baseClaims(now)
	claims["aud"] = "service_role"
	tokenString := makeToken(t, testSecret, claims)

	_, err := v.Verify(context.Background(), tokenString)
	if !errors.Is(err, auth.ErrInvalidToken) {
		t.Errorf("expected ErrInvalidToken for wrong aud, got: %v", err)
	}
}

func TestSupabaseVerifier_Verify_MissingSubject(t *testing.T) {
	t.Parallel()
	v := auth.NewSupabaseVerifier([]byte(testSecret))
	now := time.Now()
	claims := baseClaims(now)
	delete(claims, "sub")
	tokenString := makeToken(t, testSecret, claims)

	_, err := v.Verify(context.Background(), tokenString)
	if !errors.Is(err, auth.ErrInvalidToken) {
		t.Errorf("expected ErrInvalidToken for missing sub, got: %v", err)
	}
}

func TestSupabaseVerifier_Verify_DisallowsHS512Algorithm(t *testing.T) {
	t.Parallel()
	v := auth.NewSupabaseVerifier([]byte(testSecret))
	now := time.Now()
	tok := jwt.NewWithClaims(jwt.SigningMethodHS512, baseClaims(now))
	signed, err := tok.SignedString([]byte(testSecret))
	if err != nil {
		t.Fatalf("sign HS512 token: %v", err)
	}

	_, errVerify := v.Verify(context.Background(), signed)
	if !errors.Is(errVerify, auth.ErrInvalidToken) {
		t.Errorf("expected ErrInvalidToken for HS512, got: %v", errVerify)
	}
}

func TestSupabaseVerifier_Verify_RejectsAlgNone(t *testing.T) {
	t.Parallel()
	v := auth.NewSupabaseVerifier([]byte(testSecret))
	now := time.Now()
	tok := jwt.NewWithClaims(jwt.SigningMethodNone, baseClaims(now))
	signed, err := tok.SignedString(jwt.UnsafeAllowNoneSignatureType)
	if err != nil {
		t.Fatalf("sign alg=none token: %v", err)
	}

	_, errVerify := v.Verify(context.Background(), signed)
	if !errors.Is(errVerify, auth.ErrInvalidToken) {
		t.Errorf("expected ErrInvalidToken for alg=none, got: %v", errVerify)
	}
}
