//go:build integration

package redis_test

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"

	"github.com/T4ko0522/VODAI/backend/internal/config"
	infraredis "github.com/T4ko0522/VODAI/backend/internal/infra/redis"
)

func redisConfig() config.RedisConfig {
	return config.RedisConfig{
		Host:     envOr("REDIS_HOST", "localhost"),
		Port:     6379,
		Password: os.Getenv("REDIS_PASSWORD"),
		DB:       0,
	}
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func TestIntegration_PushPopRoundTrip(t *testing.T) {
	ctx := context.Background()
	client, err := infraredis.NewClient(ctx, redisConfig())
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer client.Close()

	queue := infraredis.NewQueue(client)

	// Push a job
	msg := infraredis.JobMessage{
		JobID:     "test-job-1",
		UserID:    "test-user",
		ProjectID: "test-project",
		Type:      "analyze",
		Input:     json.RawMessage(`{"asset_id":"a1","file_key":"test/path"}`),
		Attempt:   1,
		CreatedAt: time.Now().UTC(),
	}
	if err := queue.Push(ctx, msg); err != nil {
		t.Fatalf("push: %v", err)
	}

	// Verify queue length
	qLen, err := queue.Len(ctx, "analyze")
	if err != nil {
		t.Fatalf("len: %v", err)
	}
	if qLen < 1 {
		t.Fatalf("expected queue length >= 1, got %d", qLen)
	}

	// Push a result (simulating Python worker)
	result := infraredis.ResultMessage{
		JobID:      "test-job-1",
		Attempt:    1,
		Status:     "done",
		ResultPath: "analysis/test-user/test-project/a1/test-job-1",
	}
	if err := queue.PushResult(ctx, "analyze", result); err != nil {
		t.Fatalf("push result: %v", err)
	}

	// Pop result
	got, err := queue.PopResult(ctx, "analyze", 2*time.Second)
	if err != nil {
		t.Fatalf("pop result: %v", err)
	}
	if got == nil {
		t.Fatal("expected result, got nil")
	}
	if got.JobID != "test-job-1" {
		t.Errorf("job_id: got %q, want %q", got.JobID, "test-job-1")
	}
	if got.Attempt != 1 {
		t.Errorf("attempt: got %d, want %d", got.Attempt, 1)
	}
	if got.Status != "done" {
		t.Errorf("status: got %q, want %q", got.Status, "done")
	}
	if got.ResultPath != "analysis/test-user/test-project/a1/test-job-1" {
		t.Errorf("result_path: got %q, want %q", got.ResultPath, "analysis/test-user/test-project/a1/test-job-1")
	}

	// Cleanup: drain the job we pushed
	client.Del(ctx, infraredis.JobQueuePrefix+"analyze")
}
