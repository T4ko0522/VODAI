package miniostore_test

import (
	"testing"

	"github.com/T4ko0522/VODAI/backend/internal/infra/miniostore"
)

func TestChatMessageKey(t *testing.T) {
	got := miniostore.ChatMessageKey("user-1", "proj-2", "conv-3", "msg-4")
	want := "chat/user-1/proj-2/conv-3/msg-4.json"
	if got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestChatMessageAttemptKey(t *testing.T) {
	got := miniostore.ChatMessageAttemptKey("user-1", "proj-2", "conv-3", "msg-4", 2)
	want := "chat/user-1/proj-2/conv-3/msg-4/attempt-2.json"
	if got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestChatMessageAttemptKey_NonPositiveAttemptRejected(t *testing.T) {
	cases := []struct {
		name    string
		attempt int
	}{
		{"zero", 0},
		{"negative", -1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			defer func() {
				if r := recover(); r == nil {
					t.Errorf("expected panic for attempt=%d but got none", tc.attempt)
				}
			}()
			_ = miniostore.ChatMessageAttemptKey("u", "p", "c", "m", tc.attempt)
		})
	}
}

func TestChatMessageKey_PathTraversalRejected(t *testing.T) {
	cases := []struct {
		name string
		args [4]string
	}{
		{"userID with ..", [4]string{"../u", "p", "c", "m"}},
		{"projectID with /", [4]string{"u", "p/x", "c", "m"}},
		{"conversationID with empty", [4]string{"u", "p", "", "m"}},
		{"messageID with empty", [4]string{"u", "p", "c", ""}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			defer func() {
				if r := recover(); r == nil {
					t.Errorf("expected panic for %v but got none", tc.args)
				}
			}()
			_ = miniostore.ChatMessageKey(tc.args[0], tc.args[1], tc.args[2], tc.args[3])
		})
	}
}

func TestEncodeChatPayload_RoundTrip(t *testing.T) {
	in := miniostore.ChatPayload{
		Content:      "hello",
		ResponseType: "chat_reply",
		Model:        "gemini-2.0-flash",
	}
	data, err := miniostore.EncodeChatPayload(in)
	if err != nil {
		t.Fatalf("encode: %v", err)
	}
	out, err := miniostore.DecodeChatPayload(data)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if out.Content != in.Content || out.ResponseType != in.ResponseType || out.Model != in.Model {
		t.Errorf("round trip mismatch: %+v vs %+v", in, out)
	}
}
