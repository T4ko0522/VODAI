package api

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/auth"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// rateLimiter is the seam RateLimitHandler depends on; the production
// implementation is *infraredis.RateLimiter.
type rateLimiter interface {
	Allow(ctx context.Context, key string, limit int, window time.Duration) (infraredis.RateLimitDecision, error)
}

// RateLimitHandler exposes an internal, service-token-only rate limit check.
// The Next.js auth endpoints (signup/signin/...) are native to the frontend
// but delegate the limit decision here so it is Redis-backed and consistent
// across API replicas (.claude/rules/nextjs_backend.md: レート制限は Go 側で制御).
type RateLimitHandler struct {
	limiter rateLimiter
	log     *slog.Logger
}

// NewRateLimitHandler wires the handler with a limiter and logger.
func NewRateLimitHandler(limiter rateLimiter, log *slog.Logger) *RateLimitHandler {
	return &RateLimitHandler{limiter: limiter, log: log}
}

// Register mounts the internal rate limit endpoint behind the auth middleware.
func (h *RateLimitHandler) Register(mux *http.ServeMux, authMiddleware func(http.HandlerFunc) http.HandlerFunc) {
	mux.HandleFunc("POST /internal/rate-limit/check", authMiddleware(h.handleCheck))
}

const (
	// maxRateLimitWindowMs caps the requested window (1 day) so a caller
	// cannot pin unbounded sorted sets in Redis.
	maxRateLimitWindowMs = 24 * 60 * 60 * 1000
	// maxRateLimitLimit caps the requested limit defensively.
	maxRateLimitLimit = 1_000_000
	// maxRateLimitKeyLen bounds the key so a caller cannot push arbitrarily
	// long values (derived from client-controlled headers) into Redis / logs.
	maxRateLimitKeyLen = 256
)

// validRateLimitKey reports whether key is a safe, bounded identifier.
// Allowed: 1..maxRateLimitKeyLen chars of [A-Za-z0-9] plus ':' '.' '-' '_'
// (covers the "auth:<ipv4|ipv6|unknown>" keys the auth endpoints send).
func validRateLimitKey(key string) bool {
	if key == "" || len(key) > maxRateLimitKeyLen {
		return false
	}
	for _, c := range key {
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z', c >= '0' && c <= '9':
		case c == ':' || c == '.' || c == '-' || c == '_':
		default:
			return false
		}
	}
	return true
}

// truncateForLog bounds a possibly-attacker-influenced string for log output.
func truncateForLog(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "…"
}

type rateLimitCheckRequest struct {
	Key      string `json:"key"`
	Limit    int    `json:"limit"`
	WindowMs int64  `json:"window_ms"`
}

type rateLimitCheckResponse struct {
	Success   bool  `json:"success"`
	Remaining int   `json:"remaining"`
	ResetMs   int64 `json:"reset_ms"`
}

func (h *RateLimitHandler) handleCheck(w http.ResponseWriter, r *http.Request) {
	// Internal endpoint: only the trusted Next.js proxy (service token) may
	// call it. End-user JWT contexts are rejected.
	if !auth.IsServiceToken(r.Context()) {
		writeJSON(w, http.StatusForbidden, map[string]any{"error": "service token required"})
		return
	}

	var req rateLimitCheckRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "invalid json"})
		return
	}
	key := strings.TrimSpace(req.Key)
	if !validRateLimitKey(key) {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "key is missing or malformed"})
		return
	}
	if req.Limit <= 0 || req.Limit > maxRateLimitLimit {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "limit out of range"})
		return
	}
	if req.WindowMs <= 0 || req.WindowMs > maxRateLimitWindowMs {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": "window_ms out of range"})
		return
	}

	decision, err := h.limiter.Allow(r.Context(), "rl:"+key, req.Limit, time.Duration(req.WindowMs)*time.Millisecond)
	if err != nil {
		// Surface the failure; the caller (Next proxy) decides fail-open.
		// Key is bounded by validRateLimitKey but still truncated for logs.
		h.log.Error("rate limit check failed", "error", err, "key", truncateForLog(key, 64))
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"error": "rate limit backend unavailable"})
		return
	}

	writeJSON(w, http.StatusOK, rateLimitCheckResponse{
		Success:   decision.Allowed,
		Remaining: decision.Remaining,
		ResetMs:   decision.ResetMs,
	})
}
