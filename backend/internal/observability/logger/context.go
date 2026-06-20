package logger

import (
	"context"
	"log/slog"
)

type ctxKey struct{}

type requestIDKey struct{}

// WithRequestID stores the correlation request_id as a first-class context
// value (separate from the logger), so consumers that need the raw id — e.g.
// the audit writer persisting audit_logs.request_id — can retrieve it without
// parsing slog attributes. An empty id is a no-op.
func WithRequestID(ctx context.Context, requestID string) context.Context {
	if requestID == "" {
		return ctx
	}
	return context.WithValue(ctx, requestIDKey{}, requestID)
}

// RequestIDFromContext returns the request_id stored by WithRequestID, or ""
// when absent.
func RequestIDFromContext(ctx context.Context) string {
	if v, ok := ctx.Value(requestIDKey{}).(string); ok {
		return v
	}
	return ""
}

// WithLogger returns a child context carrying l. Downstream code retrieves it
// via FromContext, so request_id / job_id / user_id bound to l propagate
// through the call chain without storing context on any struct.
func WithLogger(ctx context.Context, l *slog.Logger) context.Context {
	if l == nil {
		return ctx
	}
	return context.WithValue(ctx, ctxKey{}, l)
}

// FromContext returns the logger previously stored by WithLogger. When the
// context carries no logger it falls back to slog.Default() so callers never
// need a nil check.
func FromContext(ctx context.Context) *slog.Logger {
	if l, ok := ctx.Value(ctxKey{}).(*slog.Logger); ok && l != nil {
		return l
	}
	return slog.Default()
}

// HasLogger reports whether ctx carries a logger stored by WithLogger. Callers
// that hold their own fallback logger use this to decide between the
// request-scoped logger and their fallback (FromContext alone cannot tell a
// missing logger from a deliberately stored slog.Default()).
func HasLogger(ctx context.Context) bool {
	l, ok := ctx.Value(ctxKey{}).(*slog.Logger)
	return ok && l != nil
}

// With binds a single key/value onto the context logger and returns a context
// carrying the augmented logger. It is a convenience for attaching correlation
// fields such as request_id / job_id / user_id at middleware/dispatcher
// boundaries.
func With(ctx context.Context, key string, value any) context.Context {
	l := FromContext(ctx).With(key, value)
	return WithLogger(ctx, l)
}
