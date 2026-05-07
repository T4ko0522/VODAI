package api

import (
	"strings"
	"testing"
)

func TestUserMessageTooLongCountsRunes(t *testing.T) {
	t.Parallel()

	if userMessageTooLong(strings.Repeat("あ", userMessageMaxLen)) {
		t.Fatal("4000 Japanese characters should be accepted")
	}
	if !userMessageTooLong(strings.Repeat("あ", userMessageMaxLen+1)) {
		t.Fatal("4001 Japanese characters should be rejected")
	}
}
