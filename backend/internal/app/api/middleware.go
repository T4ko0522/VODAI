package api

import (
	"context"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"

	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

// HeaderRequestID is the request/response header carrying the correlation ID.
const HeaderRequestID = "X-Request-ID"

// accessFields is a request-scoped, mutable holder the auth layer fills so the
// outer access-log middleware can report fields (user_id) that are only known
// after authentication runs. Context values are immutable and inner-handler
// context swaps do not propagate back to the middleware's request, so a shared
// pointer is the seam that lets the access log observe the resolved user_id.
type accessFields struct {
	userID string
}

type accessFieldsKey struct{}

func withAccessFields(ctx context.Context, f *accessFields) context.Context {
	return context.WithValue(ctx, accessFieldsKey{}, f)
}

func accessFieldsFromContext(ctx context.Context) (*accessFields, bool) {
	f, ok := ctx.Value(accessFieldsKey{}).(*accessFields)
	return f, ok && f != nil
}

// reqLogger returns the request-scoped logger stored by RequestLogging
// (carrying request_id and, post-auth, user_id). When the context has no
// logger — e.g. a handler invoked outside the middleware chain in a unit test
// — it falls back to base so the handler's configured logger is still used.
func reqLogger(ctx context.Context, base *slog.Logger) *slog.Logger {
	if logger.HasLogger(ctx) {
		return logger.FromContext(ctx)
	}
	if base != nil {
		return base
	}
	return slog.Default()
}

// bindUserLogging binds user_id onto the context logger (so handler/auth logs
// carry it) and records it on the access-fields holder (so the access log line
// carries it too). It is called by WithAuth once the user_id is resolved.
func bindUserLogging(ctx context.Context, userID string) context.Context {
	if userID == "" {
		return ctx
	}
	if f, ok := accessFieldsFromContext(ctx); ok {
		f.userID = userID
	}
	return logger.With(ctx, "user_id", userID)
}

// statusWriter captures the status code written by downstream handlers so the
// access log can report it. http.ResponseWriter does not expose the status
// after the fact, so we intercept WriteHeader.
type statusWriter struct {
	http.ResponseWriter
	status      int
	wroteHeader bool
}

func (w *statusWriter) WriteHeader(code int) {
	if !w.wroteHeader {
		w.status = code
		w.wroteHeader = true
	}
	w.ResponseWriter.WriteHeader(code)
}

func (w *statusWriter) Write(b []byte) (int, error) {
	if !w.wroteHeader {
		// Implicit 200 on first write, matching net/http semantics.
		w.status = http.StatusOK
		w.wroteHeader = true
	}
	return w.ResponseWriter.Write(b)
}

// Flush forwards to the underlying writer's Flusher so SSE handlers
// (chat_stream_handler) can stream incrementally. Without this, the
// type assertion `w.(http.Flusher)` fails on the wrapped writer and the
// stream would 500. No-op when the underlying writer is not a Flusher.
func (w *statusWriter) Flush() {
	if f, ok := w.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// Unwrap exposes the wrapped writer for http.ResponseController and any
// interface upgrades (e.g. Flusher/Hijacker) the standard library probes.
func (w *statusWriter) Unwrap() http.ResponseWriter {
	return w.ResponseWriter
}

// httpMetricsRecorder is the seam RequestLogging uses to emit Prometheus HTTP
// metrics. *metrics.Metrics satisfies it; defining it locally keeps the
// middleware testable and avoids importing the metrics package when metrics
// are disabled (nil recorder → no-op).
type httpMetricsRecorder interface {
	ObserveHTTP(method, route, status string, seconds float64)
}

// routeNormalizer collapses a concrete path into a low-cardinality route
// template. metrics.NormalizeRoute is the production implementation; it is a
// package-level var so the metrics package can wire it without an import cycle
// and tests can stub it.
var routeNormalizer = func(path string) string { return path }

// SetRouteNormalizer installs the route-template normaliser used for the
// Prometheus `route` label. main wires metrics.NormalizeRoute here.
func SetRouteNormalizer(fn func(string) string) {
	if fn != nil {
		routeNormalizer = fn
	}
}

// RequestLogging wraps next with request_id assignment and a one-line access
// log carrying method / path / status / duration_ms.
//
// It honours an inbound X-Request-ID (so an upstream proxy can thread its own
// correlation ID) and otherwise mints a UUIDv4. The ID is echoed back on the
// response header and bound onto a request-scoped logger stored in the
// context, so every logger.FromContext(ctx) call downstream carries it.
//
// base is the application logger (already carrying "service"). When nil,
// slog.Default() is used so the middleware is safe to wire before the logger
// is constructed in tests.
//
// rec, when non-nil, records the same request as Prometheus HTTP metrics
// (duration + count) keyed by the normalised route template. Metrics are
// emitted from the single access-log seam so there is no second wrapping layer.
func RequestLogging(base *slog.Logger, rec httpMetricsRecorder, next http.Handler) http.Handler {
	if base == nil {
		base = slog.Default()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqID := r.Header.Get(HeaderRequestID)
		if reqID == "" {
			reqID = uuid.NewString()
		}
		w.Header().Set(HeaderRequestID, reqID)

		l := base.With("request_id", reqID)
		fields := &accessFields{}
		ctx := logger.WithLogger(r.Context(), l)
		ctx = logger.WithRequestID(ctx, reqID)
		ctx = withAccessFields(ctx, fields)
		r = r.WithContext(ctx)

		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
		next.ServeHTTP(sw, r)

		elapsed := time.Since(start)

		// WithAuth records the resolved user_id into the shared fields holder,
		// so the access log line carries request_id (+ user_id when
		// authenticated) and duration_ms.
		access := logger.FromContext(r.Context())
		attrs := []any{
			"method", r.Method,
			"path", r.URL.Path,
			"status", sw.status,
			"duration_ms", elapsed.Milliseconds(),
		}
		if fields.userID != "" {
			attrs = append(attrs, "user_id", fields.userID)
		}
		access.Info("http request", attrs...)

		if rec != nil {
			rec.ObserveHTTP(
				r.Method,
				routeNormalizer(r.URL.Path),
				strconv.Itoa(sw.status),
				elapsed.Seconds(),
			)
		}
	})
}
