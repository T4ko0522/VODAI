package main

import (
	"testing"

	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

func TestIsFinalChatAttempt(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		msg  infraredis.JobMessage
		want bool
	}{
		{
			name: "intermediate attempt",
			msg:  infraredis.JobMessage{Attempt: 1, MaxAttempts: 3},
			want: false,
		},
		{
			name: "final attempt",
			msg:  infraredis.JobMessage{Attempt: 3, MaxAttempts: 3},
			want: true,
		},
		{
			name: "legacy message falls back to default",
			msg:  infraredis.JobMessage{Attempt: 3},
			want: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			if got := isFinalChatAttempt(&tt.msg); got != tt.want {
				t.Fatalf("isFinalChatAttempt() = %v, want %v", got, tt.want)
			}
		})
	}
}
