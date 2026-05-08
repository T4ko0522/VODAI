package api

import (
	"net/http"
	"slices"
	"strings"
)

// CORSMiddleware returns a handler that adds CORS headers.
// allowedOrigins が空の場合、すべてのオリジンを許可する（開発用）。
func CORSMiddleware(allowedOrigins []string, next http.Handler) http.Handler {
	allowed := make(map[string]struct{}, len(allowedOrigins))
	for _, o := range allowedOrigins {
		allowed[strings.TrimRight(o, "/")] = struct{}{}
	}
	allowAll := len(allowed) == 0

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")

		if origin != "" {
			if allowAll || isOriginAllowed(origin, allowed) {
				w.Header().Set("Access-Control-Allow-Origin", origin)
			}
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}

		// Preflight
		if r.Method == http.MethodOptions {
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Request-ID")
			w.Header().Set("Access-Control-Max-Age", "86400")
			w.WriteHeader(http.StatusNoContent)
			return
		}

		next.ServeHTTP(w, r)
	})
}

func isOriginAllowed(origin string, allowed map[string]struct{}) bool {
	normalized := strings.TrimRight(origin, "/")
	_, ok := allowed[normalized]
	return ok
}

// AllowedMethods is a convenience for checking allowed HTTP methods.
//
// CORS Preflight (OPTIONS) は CORSMiddleware 側で先に 204 を返して
// 終わっているはずだが、もしミドルウェア順序の都合でここに OPTIONS が
// 到達した場合に 405 にして preflight を壊さないよう、OPTIONS だけは
// methods 一覧に明示されていなくても素通りさせる。
func AllowedMethods(methods []string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodOptions {
			next(w, r)
			return
		}
		if !slices.Contains(methods, r.Method) {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		next(w, r)
	}
}
