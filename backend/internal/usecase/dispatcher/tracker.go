package dispatcher

import "sync"

// inflightTracker holds the IDs of jobs that this Go worker has dispatched
// to Redis and is still waiting on a result for. It is consulted by the
// heartbeat loop to refresh locked_at on those rows.
type inflightTracker struct {
	mu  sync.Mutex
	ids map[string]struct{}
}

func newInflightTracker() *inflightTracker {
	return &inflightTracker{ids: make(map[string]struct{})}
}

// Add records a newly-dispatched job id.
func (t *inflightTracker) Add(id string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.ids[id] = struct{}{}
}

// Remove drops a job id once a result has been processed (or the lease has
// been released by the stale-lock reconciler).
func (t *inflightTracker) Remove(id string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.ids, id)
}

// Snapshot returns a copy of the currently-tracked ids for the heartbeat
// to refresh locked_at on.
func (t *inflightTracker) Snapshot() []string {
	t.mu.Lock()
	defer t.mu.Unlock()
	out := make([]string, 0, len(t.ids))
	for id := range t.ids {
		out = append(out, id)
	}
	return out
}

// DropMissing removes ids from the tracker that appear in `checked` but not
// in `present`. Ids added concurrently after `checked` was captured are
// preserved.
func (t *inflightTracker) DropMissing(checked, present []string) {
	keep := make(map[string]struct{}, len(present))
	for _, id := range present {
		keep[id] = struct{}{}
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	for _, id := range checked {
		if _, ok := keep[id]; ok {
			continue
		}
		delete(t.ids, id)
	}
}
