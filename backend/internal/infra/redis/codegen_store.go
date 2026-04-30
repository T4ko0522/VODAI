package redis

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/redis/go-redis/v9"
)

// CodegenResultKeyPrefix scopes per-job code generation results.
// MinIO is the long-term home for code artifacts (see product-design.md);
// this Redis cache is the short-lived bridge while the worker has produced
// the JSON but no MinIO upload step exists yet.
const CodegenResultKeyPrefix = "vodai:codegen:result:"

// DefaultCodegenResultTTL bounds how long a finished codegen JSON stays
// reachable. The frontend should pick it up well within this window via
// polling; if it does not, the user can request a re-run.
const DefaultCodegenResultTTL = 1 * time.Hour

// ErrCodegenResultNotFound is returned by GetCodegenResult when the key
// has expired or never existed.
var ErrCodegenResultNotFound = errors.New("codegen result not found")

// CodegenStore persists validated code LLM outputs keyed by job ID.
type CodegenStore struct {
	client *redis.Client
	ttl    time.Duration
}

// NewCodegenStore wires the store with the default TTL.
func NewCodegenStore(client *redis.Client) *CodegenStore {
	return &CodegenStore{client: client, ttl: DefaultCodegenResultTTL}
}

// Save writes the raw JSON bytes under the codegen result key for jobID.
// Callers pass already-validated JSON so the worker's validation step is
// not duplicated here.
func (s *CodegenStore) Save(ctx context.Context, jobID string, payload []byte) error {
	key := CodegenResultKeyPrefix + jobID
	if err := s.client.Set(ctx, key, payload, s.ttl).Err(); err != nil {
		return fmt.Errorf("set %s: %w", key, err)
	}
	return nil
}

// SaveJSON marshals v and stores it. Convenience wrapper around Save.
func (s *CodegenStore) SaveJSON(ctx context.Context, jobID string, v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return fmt.Errorf("marshal codegen result: %w", err)
	}
	return s.Save(ctx, jobID, data)
}

// Get returns the raw JSON bytes previously stored for jobID, or
// ErrCodegenResultNotFound if the key has expired.
func (s *CodegenStore) Get(ctx context.Context, jobID string) ([]byte, error) {
	key := CodegenResultKeyPrefix + jobID
	out, err := s.client.Get(ctx, key).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, ErrCodegenResultNotFound
		}
		return nil, fmt.Errorf("get %s: %w", key, err)
	}
	return out, nil
}
