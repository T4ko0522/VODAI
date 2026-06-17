package api

import "sync"

const (
	// maxSSEConnectionsPerUser caps concurrent SSE streams a single user_id
	// may hold open. SSE streams live up to sseInitialFlushTimeout (10 min),
	// so without this an authenticated client could exhaust server goroutines
	// / file descriptors by opening many streams.
	maxSSEConnectionsPerUser = 5

	// maxSSEConnectionsTotal caps concurrent SSE streams across all users as a
	// process-wide backstop. Sized well above expected legitimate fan-out.
	maxSSEConnectionsTotal = 512
)

// sseConnLimiter bounds concurrent SSE connections both per user_id and in
// total. It is safe for concurrent use.
type sseConnLimiter struct {
	mu         sync.Mutex
	perUser    map[string]int
	total      int
	maxPerUser int
	maxTotal   int
}

func newSSEConnLimiter(maxPerUser, maxTotal int) *sseConnLimiter {
	return &sseConnLimiter{
		perUser:    make(map[string]int),
		maxPerUser: maxPerUser,
		maxTotal:   maxTotal,
	}
}

// acquire reserves a slot for userID. It returns false (without reserving)
// when either the per-user or the global cap is already reached; the caller
// must reject the request and must NOT call release in that case.
//
// A nil receiver acts as an unlimited limiter (always grants). Production
// wiring goes through NewChatHandler which always provides a real limiter;
// the nil case keeps lightweight struct-literal test handlers limit-free.
func (l *sseConnLimiter) acquire(userID string) bool {
	if l == nil {
		return true
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.total >= l.maxTotal {
		return false
	}
	if l.perUser[userID] >= l.maxPerUser {
		return false
	}
	l.perUser[userID]++
	l.total++
	return true
}

// release frees a slot previously reserved by acquire for userID.
// A nil receiver is a no-op (paired with acquire's unlimited behavior).
func (l *sseConnLimiter) release(userID string) {
	if l == nil {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.perUser[userID] <= 1 {
		delete(l.perUser, userID)
	} else {
		l.perUser[userID]--
	}
	if l.total > 0 {
		l.total--
	}
}
