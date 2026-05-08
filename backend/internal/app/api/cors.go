package api

import (
	"net/http"
	"slices"
	"strings"
)

// CORSMiddleware returns a handler that adds CORS headers.
//
// allowedOrigins が空の場合、すべてのオリジンを許可する（開発用）。
// 警告: 本番環境では allowedOrigins を必ず明示すること。allowAll=true で
// 起動すると、Origin を echo して Allow-Credentials: true を付ける挙動になり、
// 任意サイトから Cookie 付きリクエストが通る = ほぼ "*" 同等のリスクがある。
// CSRF 攻撃の入り口になり得るため、allowAll は development 専用と解釈する。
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
				// allowAll は dev のみの想定。Allow-Credentials は許可
				// オリジンに対してのみ付ける。allowAll でないオリジンに
				// echo した上で credentials を付けるのは意味がないため、
				// 許可されたオリジンのみに限定する。
				w.Header().Set("Access-Control-Allow-Credentials", "true")
			}
			w.Header().Set("Vary", "Origin")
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
