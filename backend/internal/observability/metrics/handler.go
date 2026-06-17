package metrics

import (
	"crypto/subtle"
	"net/http"
	"strings"

	"github.com/prometheus/client_golang/prometheus/promhttp"
)

// Handler returns the /metrics HTTP handler guarded per 20-observability §3.5.
//
// Authentication rules (token = METRICS_TOKEN):
//   - token set: require it via Authorization: Bearer <token> or ?token=<token>;
//     otherwise 401. This is the production path (Prometheus pulls with the
//     token).
//   - token empty AND production: the endpoint is disabled (503) so internal
//     metrics are never exposed unauthenticated.
//   - token empty AND non-production: open, to keep local dev / pull frictionless.
func (m *Metrics) Handler(token string, isProduction bool) http.Handler {
	exporter := promhttp.HandlerFor(m.registry, promhttp.HandlerOpts{})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if token == "" {
			if isProduction {
				http.Error(w, "metrics disabled", http.StatusServiceUnavailable)
				return
			}
			exporter.ServeHTTP(w, r)
			return
		}
		if !metricsTokenMatches(r, token) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		exporter.ServeHTTP(w, r)
	})
}

func metricsTokenMatches(r *http.Request, token string) bool {
	if presented := bearerFromHeader(r.Header.Get("Authorization")); presented != "" {
		if subtle.ConstantTimeCompare([]byte(presented), []byte(token)) == 1 {
			return true
		}
	}
	if q := r.URL.Query().Get("token"); q != "" {
		if subtle.ConstantTimeCompare([]byte(q), []byte(token)) == 1 {
			return true
		}
	}
	return false
}

func bearerFromHeader(authorization string) string {
	parts := strings.SplitN(strings.TrimSpace(authorization), " ", 2)
	if len(parts) != 2 || !strings.EqualFold(parts[0], "Bearer") {
		return ""
	}
	return strings.TrimSpace(parts[1])
}
