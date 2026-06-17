package metering

import (
	"context"

	"github.com/T4ko0522/VODAI/backend/internal/observability/logger"
)

// requestIDFromContext returns the correlation request_id stored by the HTTP
// middleware (logger.WithRequestID). The audit writer uses it to populate
// audit_logs.request_id so audit rows correlate with access logs (T-14).
func requestIDFromContext(ctx context.Context) string {
	return logger.RequestIDFromContext(ctx)
}
