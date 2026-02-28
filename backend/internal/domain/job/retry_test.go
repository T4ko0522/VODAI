package job

import (
	"testing"
	"time"
)

func TestComputeNextRunAtWithConfig(t *testing.T) {
	now := time.Date(2026, 2, 24, 10, 0, 0, 0, time.UTC)
	cfg := RetryConfig{
		BaseDelay: 5 * time.Second,
		MaxDelay:  5 * time.Minute,
		MaxJitter: 1 * time.Second,
	}

	got := ComputeNextRunAtWithConfig(now, 2, cfg, func(int64) int64 {
		return int64(250 * time.Millisecond)
	})
	want := now.Add(20*time.Second + 250*time.Millisecond)
	if !got.Equal(want) {
		t.Fatalf("got=%s want=%s", got, want)
	}
}

func TestComputeNextRunAtWithConfigCappedByMaxDelay(t *testing.T) {
	now := time.Date(2026, 2, 24, 10, 0, 0, 0, time.UTC)
	cfg := RetryConfig{
		BaseDelay: 5 * time.Second,
		MaxDelay:  5 * time.Minute,
		MaxJitter: 1 * time.Second,
	}

	got := ComputeNextRunAtWithConfig(now, 10, cfg, func(int64) int64 { return 0 })
	want := now.Add(5 * time.Minute)
	if !got.Equal(want) {
		t.Fatalf("got=%s want=%s", got, want)
	}
}
