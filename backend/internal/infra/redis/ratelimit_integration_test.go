//go:build integration

package redis_test

import (
	"context"
	"testing"
	"time"

	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

// TestIntegration_RateLimiter_SlidingWindow exercises the Lua sliding-window
// against a real Redis. Run with: go test -tags integration ./internal/infra/redis/...
func TestIntegration_RateLimiter_SlidingWindow(t *testing.T) {
	ctx := context.Background()
	client, err := infraredis.NewClient(ctx, redisConfig())
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer client.Close()

	limiter := infraredis.NewRateLimiter(client)
	// Unique key per run so repeated runs do not interfere.
	key := "rl:test:" + time.Now().Format("150405.000000")
	const limit = 3
	window := time.Second

	// First `limit` calls are allowed, remaining counts down.
	for i := 0; i < limit; i++ {
		dec, err := limiter.Allow(ctx, key, limit, window)
		if err != nil {
			t.Fatalf("allow %d: %v", i, err)
		}
		if !dec.Allowed {
			t.Fatalf("call %d should be allowed", i)
		}
		if dec.Remaining != limit-i-1 {
			t.Fatalf("call %d remaining: got %d, want %d", i, dec.Remaining, limit-i-1)
		}
	}

	// Next call exceeds the limit.
	denied, err := limiter.Allow(ctx, key, limit, window)
	if err != nil {
		t.Fatalf("allow over limit: %v", err)
	}
	if denied.Allowed {
		t.Fatal("call over limit should be denied")
	}
	if denied.ResetMs <= 0 || denied.ResetMs > window.Milliseconds() {
		t.Fatalf("resetMs out of range: %d", denied.ResetMs)
	}

	// After the window elapses, the limiter allows again.
	time.Sleep(window + 100*time.Millisecond)
	again, err := limiter.Allow(ctx, key, limit, window)
	if err != nil {
		t.Fatalf("allow after window: %v", err)
	}
	if !again.Allowed {
		t.Fatal("call after window should be allowed")
	}

	_ = client.Del(ctx, key).Err()
}
