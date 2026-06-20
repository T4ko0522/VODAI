package api

import (
	"sync"
	"testing"
)

func TestSSEConnLimiter_PerUserCap(t *testing.T) {
	t.Parallel()
	l := newSSEConnLimiter(2, 100)

	for n := range 2 {
		if !l.acquire("u1") {
			t.Fatalf("acquisition %d for u1 should succeed", n+1)
		}
	}
	if l.acquire("u1") {
		t.Fatal("third acquisition for u1 must be rejected (per-user cap=2)")
	}
	// A different user is unaffected by u1's cap.
	if !l.acquire("u2") {
		t.Fatal("u2 should acquire despite u1 being capped")
	}
	// Releasing one u1 slot frees capacity for u1 again.
	l.release("u1")
	if !l.acquire("u1") {
		t.Fatal("u1 should acquire again after release")
	}
}

func TestSSEConnLimiter_TotalCap(t *testing.T) {
	t.Parallel()
	l := newSSEConnLimiter(100, 2)

	if !l.acquire("a") {
		t.Fatal("first acquisition should succeed under total cap=2")
	}
	if !l.acquire("b") {
		t.Fatal("second acquisition should succeed under total cap=2")
	}
	if l.acquire("c") {
		t.Fatal("third acquisition must be rejected (total cap=2)")
	}
	l.release("a")
	if !l.acquire("c") {
		t.Fatal("acquisition should succeed after a slot is released")
	}
}

func TestSSEConnLimiter_NilReceiverIsUnlimited(t *testing.T) {
	t.Parallel()
	var l *sseConnLimiter // nil
	if !l.acquire("anyone") {
		t.Fatal("nil limiter must always grant")
	}
	l.release("anyone") // must not panic
}

func TestSSEConnLimiter_ReleaseDoesNotUnderflow(t *testing.T) {
	t.Parallel()
	l := newSSEConnLimiter(2, 2)
	// Release without a matching acquire must not drive counters negative or
	// panic; a subsequent acquire must still respect the cap.
	l.release("u1")
	for n := range 2 {
		if !l.acquire("u1") {
			t.Fatalf("acquisition %d should succeed", n+1)
		}
	}
	if l.acquire("u1") {
		t.Fatal("per-user cap must still hold after a spurious release")
	}
}

func TestSSEConnLimiter_ConcurrentAccessIsRaceFree(t *testing.T) {
	t.Parallel()
	l := newSSEConnLimiter(50, 1000)
	var wg sync.WaitGroup
	for range 200 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if l.acquire("shared") {
				l.release("shared")
			}
		}()
	}
	wg.Wait()
	// After all paired acquire/release calls settle, a fresh acquire/release
	// cycle must behave normally (counters returned to a consistent state).
	if !l.acquire("shared") {
		t.Fatal("limiter should grant after concurrent churn settles")
	}
	l.release("shared")
}
