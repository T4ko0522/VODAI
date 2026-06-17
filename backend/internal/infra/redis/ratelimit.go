package redis

import (
	"context"
	"fmt"
	"strconv"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

// RateLimiter is a Redis-backed sliding-window rate limiter shared by the
// API service. Auth endpoints live in the Next.js layer but delegate the
// limit decision here so the window is consistent across all API replicas
// (replacing the previous per-process in-memory limiter).
type RateLimiter struct {
	client *redis.Client
	// instanceID makes sorted-set members unique across replicas. seq alone
	// is only process-local, so two replicas hitting the same key in the same
	// millisecond with the same seq would collide on ZADD and undercount.
	instanceID string
	// seq disambiguates members created within the same millisecond on this
	// instance so concurrent hits are not collapsed onto one entry.
	seq atomic.Uint64
}

// NewRateLimiter constructs a RateLimiter over the given Redis client.
func NewRateLimiter(client *redis.Client) *RateLimiter {
	return &RateLimiter{client: client, instanceID: uuid.NewString()}
}

// RateLimitDecision is the outcome of a single Allow check.
type RateLimitDecision struct {
	Allowed   bool
	Remaining int
	ResetMs   int64
}

// slidingWindowScript atomically (1) evicts entries older than the window,
// (2) counts the survivors, and (3) records the new hit only when under the
// limit. Returns {allowed(1/0), remaining, resetMs}. Running it as a single
// Lua script avoids the check-then-act race a multi-command pipeline has.
var slidingWindowScript = redis.NewScript(`
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', key, 0, now - window)
local count = redis.call('ZCARD', key)
if count >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local resetMs = window
  if oldest[2] ~= nil then
    resetMs = (tonumber(oldest[2]) + window) - now
    if resetMs < 0 then resetMs = 0 end
  end
  return {0, 0, resetMs}
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, window)
return {1, limit - count - 1, window}
`)

// Allow records one hit for key and reports whether it stays within limit
// over the sliding window. A non-nil error means the decision is unknown
// (e.g. Redis unreachable); callers decide whether to fail open or closed.
func (r *RateLimiter) Allow(ctx context.Context, key string, limit int, window time.Duration) (RateLimitDecision, error) {
	nowMs := time.Now().UnixMilli()
	windowMs := window.Milliseconds()
	// ts + per-replica instanceID + per-instance seq → globally unique member.
	member := strconv.FormatInt(nowMs, 10) + "-" + r.instanceID + "-" + strconv.FormatUint(r.seq.Add(1), 10)

	res, err := slidingWindowScript.Run(ctx, r.client,
		[]string{key}, nowMs, windowMs, limit, member).Int64Slice()
	if err != nil {
		return RateLimitDecision{}, fmt.Errorf("run sliding window script: %w", err)
	}
	if len(res) != 3 {
		return RateLimitDecision{}, fmt.Errorf("unexpected rate limit result length: %d", len(res))
	}
	return RateLimitDecision{
		Allowed:   res[0] == 1,
		Remaining: int(res[1]),
		ResetMs:   res[2],
	}, nil
}
