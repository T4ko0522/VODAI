package auth

import "context"

type ctxKey int

const (
	ctxKeyUserID ctxKey = iota
	ctxKeyServiceToken
)

// WithUserID returns a child context carrying the authenticated Supabase
// user_id (sub claim). An empty value is treated as no-op so handlers cannot
// be tricked into seeing a blank user as authenticated.
func WithUserID(ctx context.Context, userID string) context.Context {
	if userID == "" {
		return ctx
	}
	return context.WithValue(ctx, ctxKeyUserID, userID)
}

// UserIDFromContext extracts the user_id previously stored by WithUserID.
// Returns ("", false) when no user_id is associated with the context.
func UserIDFromContext(ctx context.Context) (string, bool) {
	v, ok := ctx.Value(ctxKeyUserID).(string)
	if !ok || v == "" {
		return "", false
	}
	return v, true
}

// WithServiceToken marks a request as authenticated by an internal service
// token. It is intentionally separate from user_id because proxied service
// requests may also carry a user context.
func WithServiceToken(ctx context.Context) context.Context {
	return context.WithValue(ctx, ctxKeyServiceToken, true)
}

// IsServiceToken reports whether the request was authenticated by an internal
// service token rather than directly by a Supabase end-user JWT.
func IsServiceToken(ctx context.Context) bool {
	v, ok := ctx.Value(ctxKeyServiceToken).(bool)
	return ok && v
}
