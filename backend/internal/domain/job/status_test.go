package job

import "testing"

func TestCanTransitionAllowed(t *testing.T) {
	tests := []struct {
		from Status
		to   Status
	}{
		{from: StatusQueued, to: StatusRunning},
		{from: StatusQueued, to: StatusCancelRequested},
		{from: StatusRunning, to: StatusDLQ},
		{from: StatusUploading, to: StatusDLQ},
		{from: StatusFailed, to: StatusQueued},
		{from: StatusCancelRequested, to: StatusCancelled},
	}

	for _, tc := range tests {
		if !CanTransition(tc.from, tc.to) {
			t.Fatalf("expected transition to be allowed: %s -> %s", tc.from, tc.to)
		}
	}
}

func TestCanTransitionDenied(t *testing.T) {
	tests := []struct {
		from Status
		to   Status
	}{
		{from: StatusQueued, to: StatusCancelled},
		{from: StatusQueued, to: StatusDone},
		{from: StatusDone, to: StatusQueued},
		{from: StatusCancelled, to: StatusQueued},
		{from: StatusRunning, to: StatusDone},
	}

	for _, tc := range tests {
		if CanTransition(tc.from, tc.to) {
			t.Fatalf("expected transition to be denied: %s -> %s", tc.from, tc.to)
		}
	}
}
