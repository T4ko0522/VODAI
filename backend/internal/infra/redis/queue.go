package redis

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

// Queue key naming convention.
const (
	JobQueuePrefix    = "vodai:jobs:"    // vodai:jobs:{type}
	ResultQueuePrefix = "vodai:results:" // vodai:results:{type}
)

// JobMessage is the payload pushed to the Redis job queue.
type JobMessage struct {
	JobID       string          `json:"job_id"`
	UserID      string          `json:"user_id"`
	ProjectID   string          `json:"project_id"`
	Type        string          `json:"type"`
	Input       json.RawMessage `json:"input"`
	Attempt     int             `json:"attempt"`
	MaxAttempts int             `json:"max_attempts,omitempty"`
	CreatedAt   time.Time       `json:"created_at"`
}

// ResultMessage is the payload pushed by the worker to the result queue.
// Attempt is required so that delayed results from a previous attempt
// cannot complete or fail a job that has since been retried.
//
// PersistAttempts is a worker-internal counter used to bound how many
// times handleResultPersistFailure may re-enqueue this result on a
// transient DB failure. It is not part of the queue protocol and
// producers should leave it unset.
type ResultMessage struct {
	JobID           string `json:"job_id"`
	Attempt         int    `json:"attempt"`
	Status          string `json:"status"` // "done" or "failed"
	Error           string `json:"error,omitempty"`
	ErrorCode       string `json:"error_code,omitempty"`
	ResultPath      string `json:"result_path,omitempty"`      // MinIO path
	PersistAttempts int    `json:"persist_attempts,omitempty"` // worker-internal requeue counter
}

// Queue wraps Redis client for job queue operations.
type Queue struct {
	client *redis.Client
}

// NewQueue creates a new Queue instance.
func NewQueue(client *redis.Client) *Queue {
	return &Queue{client: client}
}

// Push enqueues a job message to the type-specific queue.
func (q *Queue) Push(ctx context.Context, msg JobMessage) error {
	data, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("marshal job message: %w", err)
	}

	key := JobQueuePrefix + msg.Type
	if err := q.client.LPush(ctx, key, data).Err(); err != nil {
		return fmt.Errorf("lpush %s: %w", key, err)
	}
	return nil
}

// PopResult blocks until a result is available on the result queue.
// Returns nil message and nil error when context is cancelled.
func (q *Queue) PopResult(ctx context.Context, jobType string, timeout time.Duration) (*ResultMessage, error) {
	key := ResultQueuePrefix + jobType
	result, err := q.client.BRPop(ctx, timeout, key).Result()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, nil
		}
		return nil, fmt.Errorf("brpop %s: %w", key, err)
	}

	// BRPop returns [key, value]
	if len(result) < 2 {
		return nil, nil
	}

	var msg ResultMessage
	if err := json.Unmarshal([]byte(result[1]), &msg); err != nil {
		return nil, fmt.Errorf("unmarshal result message: %w", err)
	}
	return &msg, nil
}

// PopJob blocks until a job is available on the type-specific job queue.
// Returns (nil, nil) when no job is available within timeout or when ctx
// is cancelled, mirroring PopResult so callers can use a uniform loop.
func (q *Queue) PopJob(ctx context.Context, jobType string, timeout time.Duration) (*JobMessage, error) {
	key := JobQueuePrefix + jobType
	result, err := q.client.BRPop(ctx, timeout, key).Result()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, nil
		}
		return nil, fmt.Errorf("brpop %s: %w", key, err)
	}

	if len(result) < 2 {
		return nil, nil
	}

	var msg JobMessage
	if err := json.Unmarshal([]byte(result[1]), &msg); err != nil {
		return nil, fmt.Errorf("unmarshal job message: %w", err)
	}
	return &msg, nil
}

// PushResult enqueues a result message (used by tests or if worker pushes via Go).
func (q *Queue) PushResult(ctx context.Context, jobType string, msg ResultMessage) error {
	data, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("marshal result message: %w", err)
	}

	key := ResultQueuePrefix + jobType
	if err := q.client.LPush(ctx, key, data).Err(); err != nil {
		return fmt.Errorf("lpush %s: %w", key, err)
	}
	return nil
}

// Len returns the current length of a job queue.
func (q *Queue) Len(ctx context.Context, jobType string) (int64, error) {
	key := JobQueuePrefix + jobType
	return q.client.LLen(ctx, key).Result()
}
