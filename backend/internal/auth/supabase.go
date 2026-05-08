// Package auth provides Supabase JWT verification utilities for backend HTTP middlewares.
//
// The verifier validates HS256-signed Supabase access tokens using the project's
// JWT secret (SUPABASE_JWT_SECRET). It rejects tokens that are expired, missing
// required claims (`sub`, `aud=authenticated`), or signed with a different algorithm.
package auth

import (
	"context"
	"errors"
	"fmt"

	"github.com/golang-jwt/jwt/v5"
)

// ErrInvalidToken is returned when a token cannot be verified for any reason
// (signature mismatch, expired, malformed, missing claims, wrong algorithm).
// Callers should treat this as 401 Unauthorized.
var ErrInvalidToken = errors.New("invalid token")

// expectedAudience is the audience claim Supabase issues for end-user
// (non-service-role) sessions. Service-role tokens carry aud="service_role"
// and must NEVER be accepted via the user JWT path.
const expectedAudience = "authenticated"

// SupabaseClaims is the subset of Supabase JWT claims this backend cares about.
type SupabaseClaims struct {
	Subject string
	Email   string
	Role    string
}

// SupabaseVerifier validates Supabase-issued JWTs (HS256) against the project secret.
type SupabaseVerifier struct {
	secret []byte
}

// NewSupabaseVerifier constructs a verifier for the given HS256 secret.
// The secret should be Supabase's "JWT Secret" (Project Settings > API).
func NewSupabaseVerifier(secret []byte) *SupabaseVerifier {
	return &SupabaseVerifier{secret: secret}
}

// Verify parses and validates the given bearer token and returns the
// extracted claims on success. Any failure mode is collapsed into
// ErrInvalidToken (with a wrapped reason for logs) so callers can respond
// with a single 401 path without leaking specifics.
//
// JWT 検証は純粋な CPU 処理で I/O が無いため ctx 自体は parser に渡さないが、
// 親 ctx が既にキャンセル済みの場合は無駄な計算をせず即時に return する。
func (v *SupabaseVerifier) Verify(ctx context.Context, tokenString string) (*SupabaseClaims, error) {
	if err := ctx.Err(); err != nil {
		return nil, fmt.Errorf("%w: %s", ErrInvalidToken, err.Error())
	}

	if tokenString == "" {
		return nil, fmt.Errorf("%w: empty token", ErrInvalidToken)
	}

	parser := jwt.NewParser(
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Name}),
		jwt.WithExpirationRequired(),
		jwt.WithAudience(expectedAudience),
	)

	token, err := parser.Parse(tokenString, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("%w: unexpected signing method", ErrInvalidToken)
		}
		return v.secret, nil
	})
	if err != nil {
		return nil, fmt.Errorf("%w: %s", ErrInvalidToken, err.Error())
	}
	if !token.Valid {
		return nil, fmt.Errorf("%w: token not valid", ErrInvalidToken)
	}

	mapClaims, ok := token.Claims.(jwt.MapClaims)
	if !ok {
		return nil, fmt.Errorf("%w: unexpected claims type", ErrInvalidToken)
	}

	sub, _ := mapClaims["sub"].(string)
	if sub == "" {
		return nil, fmt.Errorf("%w: missing sub", ErrInvalidToken)
	}

	claims := &SupabaseClaims{Subject: sub}
	if email, ok := mapClaims["email"].(string); ok {
		claims.Email = email
	}
	if role, ok := mapClaims["role"].(string); ok {
		claims.Role = role
	}
	return claims, nil
}
