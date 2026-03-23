package llm

import "context"

// Client abstracts LLM API calls. Implementations must be safe for concurrent use.
type Client interface {
	// Complete sends a chat completion request and returns the full response.
	Complete(ctx context.Context, role Role, messages []Message) (string, error)

	// Stream sends a chat completion request and returns a channel of streaming events.
	// The channel is closed when the response is complete or an error occurs.
	// If an error occurs mid-stream, the final StreamEvent will have Done=true
	// and the method returns a non-nil error via the channel close + separate error.
	Stream(ctx context.Context, role Role, messages []Message) (<-chan StreamEvent, error)
}
