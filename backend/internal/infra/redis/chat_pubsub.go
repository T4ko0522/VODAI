package redis

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/redis/go-redis/v9"
)

// ChatStreamChannelPrefix scopes the Pub/Sub channel for a single
// assistant message. Subscribers tail the channel keyed by message id;
// publishers (the chat_understanding worker) emit lifecycle events here
// so the SSE endpoint can forward them as Server-Sent Events.
const ChatStreamChannelPrefix = "vodai:chat:stream:"

// ChatEventType is the discriminator on the SSE event field.
//
//	chunk  — partial content delta (reserved for streaming LLM, not yet emitted)
//	meta   — metadata update mid-flight (e.g. response_type / codegen_job_id)
//	done   — terminal success; carries the full content
//	failed — terminal failure; carries error / error_code
type ChatEventType string

const (
	ChatEventChunk  ChatEventType = "chunk"
	ChatEventMeta   ChatEventType = "meta"
	ChatEventDone   ChatEventType = "done"
	ChatEventFailed ChatEventType = "failed"
)

// ChatEvent is the JSON wire format for messages on the chat stream channel.
//
// Fields outside the schema are ignored on read, so worker-side additions
// can roll out before the SSE handler learns about them.
type ChatEvent struct {
	Type      ChatEventType   `json:"type"`
	Content   string          `json:"content,omitempty"`
	Status    string          `json:"status,omitempty"`
	Metadata  json.RawMessage `json:"metadata,omitempty"`
	Error     string          `json:"error,omitempty"`
	ErrorCode string          `json:"error_code,omitempty"`
}

// ChatPubSub is a thin wrapper over the go-redis Pub/Sub primitives that
// owns the per-message channel naming convention.
type ChatPubSub struct {
	client *redis.Client
}

func NewChatPubSub(client *redis.Client) *ChatPubSub {
	return &ChatPubSub{client: client}
}

// Publish sends an event to the channel for a single assistant message.
// Returns an error if marshalling or the Redis PUBLISH fails. It is OK
// to publish to a channel with no subscribers — Redis discards it.
func (p *ChatPubSub) Publish(ctx context.Context, messageID string, event ChatEvent) error {
	data, err := json.Marshal(event)
	if err != nil {
		return fmt.Errorf("marshal chat event: %w", err)
	}
	channel := ChatStreamChannelPrefix + messageID
	if err := p.client.Publish(ctx, channel, data).Err(); err != nil {
		return fmt.Errorf("publish %s: %w", channel, err)
	}
	return nil
}

// ChatSubscription wraps a Redis subscription with a parsed-event channel.
// Callers must Close it when finished to release the underlying connection.
type ChatSubscription struct {
	pubsub *redis.PubSub
	Events chan ChatEvent
}

func (s *ChatSubscription) Close() error {
	if s.pubsub == nil {
		return nil
	}
	return s.pubsub.Close()
}

// NewTestSubscription creates a ChatSubscription backed by an in-memory events
// channel. The underlying redis.PubSub is nil so Close is a no-op.
// Intended for unit tests that need to inject synthetic events without a real
// Redis connection.
func NewTestSubscription(events chan ChatEvent) *ChatSubscription {
	return &ChatSubscription{pubsub: nil, Events: events}
}

// Subscribe creates a subscription on the channel for messageID and starts
// a goroutine that decodes incoming Redis messages into ChatEvent values.
// The goroutine exits when ctx is cancelled or the underlying pubsub
// closes; in both cases Events is closed so receivers see EOF.
func (p *ChatPubSub) Subscribe(ctx context.Context, messageID string) (*ChatSubscription, error) {
	channel := ChatStreamChannelPrefix + messageID
	pubsub := p.client.Subscribe(ctx, channel)
	// Force a round trip to surface auth / connectivity errors here
	// rather than on the first message.
	if _, err := pubsub.Receive(ctx); err != nil {
		_ = pubsub.Close()
		return nil, fmt.Errorf("subscribe %s: %w", channel, err)
	}

	events := make(chan ChatEvent, 16)
	sub := &ChatSubscription{pubsub: pubsub, Events: events}

	go func() {
		defer close(events)
		ch := pubsub.Channel()
		for {
			select {
			case <-ctx.Done():
				return
			case raw, ok := <-ch:
				if !ok {
					return
				}
				var ev ChatEvent
				if err := json.Unmarshal([]byte(raw.Payload), &ev); err != nil {
					continue
				}
				select {
				case events <- ev:
				case <-ctx.Done():
					return
				}
			}
		}
	}()

	return sub, nil
}
